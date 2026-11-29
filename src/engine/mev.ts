/**
 * Local Simulated Execution-Layer Priority Fees & MEV-Boost Timing Games
 * 100% deterministic local simulation — zero external RPCs or relays.
 */

import { formatGweiToEth, nextDeterministicRandom } from './math';
import type { SpecTraceEntry } from './types';

export interface MevBidQuote {
  localValueGwei: bigint;
  mevRelayImmediateGwei: bigint;
  mevTiming15sGwei: bigint;
  mevTiming25sGwei: bigint;
  volatilityLabel: 'CALM' | 'ELEVATED' | 'SPIKE';
  relayOutageRiskPct: number;
  orphanRiskAt0sPct: number;
  orphanRiskAt15sPct: number;
  orphanRiskAt25sPct: number;
}

/**
 * Generate realistic local vs MEV-Boost execution-layer quotes for a proposal slot.
 */
export function generateMevBidQuote(params: {
  slot: number;
  seed: number;
  volatilityBoost?: boolean;
  relayOutageActive?: boolean;
}): { quote: MevBidQuote; nextSeed: number } {
  const { slot, seed, volatilityBoost = false, relayOutageActive = false } = params;
  const r1 = nextDeterministicRandom(seed + slot * 31);
  const r2 = nextDeterministicRandom(r1.nextSeed);

  const spike = volatilityBoost || r1.value > 0.78;
  const elevated = !spike && r1.value > 0.45;
  const volatilityLabel = spike ? 'SPIKE' : elevated ? 'ELEVATED' : 'CALM';

  // Local mempool priority fees: 0.012 - 0.045 ETH
  const localEthMicro = BigInt(Math.round((12_000 + r2.value * 18_000) * (spike ? 1.7 : 1)));
  const localValueGwei = localEthMicro * 1_000n; // microETH -> Gwei

  // MEV-Boost relay bid at 0.0s: 1.5x - 3.5x local
  const mevMultiplier = spike ? 42n : elevated ? 22n : 15n;
  const mevRelayImmediateGwei = (localValueGwei * mevMultiplier) / 10n;

  // Timing game bids grow as arbitrageurs observe CEX price updates deeper into the slot
  const mevTiming15sGwei = (mevRelayImmediateGwei * 145n) / 100n;
  const mevTiming25sGwei = (mevRelayImmediateGwei * 210n) / 100n;

  return {
    quote: {
      localValueGwei,
      mevRelayImmediateGwei,
      mevTiming15sGwei,
      mevTiming25sGwei,
      volatilityLabel,
      relayOutageRiskPct: relayOutageActive ? 75 : 6,
      orphanRiskAt0sPct: 1,
      orphanRiskAt15sPct: 18,
      orphanRiskAt25sPct: 58,
    },
    nextSeed: r2.nextSeed,
  };
}

/**
 * Evaluate the outcome of a player's block proposal timing & build-source choice.
 */
export function evaluateProposalBuild(params: {
  slot: number;
  epoch: number;
  timingDelaySec: number;
  buildSource: 'local' | 'mev_boost';
  quote: MevBidQuote;
  networkLatencyMs: number;
  relayOutageActive: boolean;
  seed: number;
}): {
  arrivalTimeSec: number;
  executionValueGwei: bigint;
  relayFailedFallbackLocal: boolean;
  trace: SpecTraceEntry;
  nextSeed: number;
} {
  const {
    slot,
    epoch,
    timingDelaySec,
    buildSource,
    quote,
    networkLatencyMs,
    relayOutageActive,
    seed,
  } = params;

  const r1 = nextDeterministicRandom(seed + slot * 53);
  // Propagation jitter (0.4s to 1.6s + configured network latency)
  const propagationSec = 0.55 + r1.value * 0.95 + networkLatencyMs / 1000;

  let effectiveSource = buildSource;
  let relayFailedFallbackLocal = false;

  if (buildSource === 'mev_boost' && relayOutageActive) {
    // Relay times out for 1.8s before falling back to local execution client
    relayFailedFallbackLocal = true;
    effectiveSource = 'local';
  }

  const rawArrival =
    timingDelaySec + propagationSec + (relayFailedFallbackLocal ? 1.8 : 0);
  const arrivalTimeSec = Math.round(rawArrival * 100) / 100;

  let executionValueGwei = quote.localValueGwei;
  if (effectiveSource === 'mev_boost') {
    if (timingDelaySec >= 2.2) {
      executionValueGwei = quote.mevTiming25sGwei;
    } else if (timingDelaySec >= 1.0) {
      executionValueGwei = quote.mevTiming15sGwei;
    } else {
      executionValueGwei = quote.mevRelayImmediateGwei;
    }
  }

  const missedProposerBoost = arrivalTimeSec >= 4.0;
  const trace: SpecTraceEntry = {
    id: `mev-${slot}`,
    slot,
    epoch,
    specFunction:
      buildSource === 'mev_boost'
        ? 'get_payload_from_builder (MEV-Boost Timing)'
        : 'build_local_execution_payload',
    category: 'MEV',
    deltaGwei: missedProposerBoost ? 0n : executionValueGwei,
    formulaText: `arrival = delay(${timingDelaySec.toFixed(1)}s) + p2p_prop(${propagationSec.toFixed(2)}s)${relayFailedFallbackLocal ? ' + relay_timeout(1.80s)' : ''} = ${arrivalTimeSec.toFixed(2)}s (deadline 4.00s) | EL_fee = ${formatGweiToEth(executionValueGwei, 4)} ETH`,
    beginnerSummary: relayFailedFallbackLocal
      ? `The MEV-Boost relay suffered an outage, adding 1.8s delay before falling back to your local Execution Client (${arrivalTimeSec.toFixed(2)}s arrival).`
      : missedProposerBoost
      ? `Holding the block ${timingDelaySec.toFixed(1)}s for extra MEV pushed propagation to ${arrivalTimeSec.toFixed(2)}s — PAST the 4.0s attestation cliff! Your block lost Proposer Boost and risks being reorged out.`
      : `Published via ${effectiveSource === 'local' ? 'local censorship-resistant builder' : 'MEV-Boost relay'} at ${arrivalTimeSec.toFixed(2)}s (< 4.0s deadline), securing Proposer Boost and ${formatGweiToEth(executionValueGwei, 4)} ETH in execution fees.`,
    mainnetNote:
      'Execution-layer fees and MEV flow straight to your fee recipient address immediately when the block stays canonical — if reorged out, you lose both EL fees and CL proposer rewards.',
  };

  return {
    arrivalTimeSec,
    executionValueGwei,
    relayFailedFallbackLocal,
    trace,
    nextSeed: r1.nextSeed,
  };
}
