/**
 * Simulated Validator Peer Cohorts (64 - 128 validators)
 * Models realistic Ethereum client diversity (including a 58% supermajority client),
 * delayed peers, and adversarial proposers / attesters.
 */

import {
  FAR_FUTURE_EPOCH,
  MIN_ACTIVATION_BALANCE,
} from './constants';
import { nextDeterministicRandom } from './math';
import type {
  ConsensusClientId,
  ExecutionClientId,
  PeerCohortType,
  Validator,
} from './types';

export interface ClientMetadata {
  id: ConsensusClientId;
  name: string;
  networkSharePct: number;
  isSupermajority: boolean;
  description: string;
}

export const CONSENSUS_CLIENTS: Record<ConsensusClientId, ClientMetadata> = {
  lighthouse: {
    id: 'lighthouse',
    name: 'Lighthouse-Sim',
    networkSharePct: 22,
    isSupermajority: false,
    description: 'Rust consensus client (minority client — protected from supermajority bug correlation).',
  },
  prysm: {
    id: 'prysm',
    name: 'Prysm-Sim [SUPERMAJORITY 58%]',
    networkSharePct: 58,
    isSupermajority: true,
    description: 'Go consensus client holding >50% simulated stake share. A critical bug here halts finality and risks catastrophic correlated slashing!',
  },
  teku: {
    id: 'teku',
    name: 'Teku-Sim',
    networkSharePct: 12,
    isSupermajority: false,
    description: 'Java institutional consensus client with low correlated failure risk.',
  },
  nimbus: {
    id: 'nimbus',
    name: 'Nimbus-Sim',
    networkSharePct: 8,
    isSupermajority: false,
    description: 'Lightweight Nim consensus client tuned for low memory & low bandwidth home stakers.',
  },
};

export const EXECUTION_CLIENTS: Record<
  ExecutionClientId,
  { id: ExecutionClientId; name: string; sharePct: number; description: string }
> = {
  geth: {
    id: 'geth',
    name: 'Geth-Sim',
    sharePct: 48,
    description: 'Battle-tested Go execution client.',
  },
  nethermind: {
    id: 'nethermind',
    name: 'Nethermind-Sim',
    sharePct: 32,
    description: 'High-throughput .NET execution client with fast pruning.',
  },
  reth: {
    id: 'reth',
    name: 'Reth-Sim',
    sharePct: 20,
    description: 'Modular Rust execution client with compact disk footprint.',
  },
};

function makeHexPubkey(index: number): string {
  const hex = index.toString(16).padStart(4, '0');
  return `0x${hex}a7f3...${(index * 7919).toString(16).slice(-4).padStart(4, '0')}`;
}

/**
 * Build initial validator registry with player validator(s) at index 0..(playerCount-1)
 * and simulated peers distributed across realistic client shares.
 */
export function createValidatorSet(params: {
  totalCount: number;
  playerCount: number;
  playerConsensusClient: ConsensusClientId;
  playerExecutionClient: ExecutionClientId;
  playerInitialBalanceGwei?: bigint;
  seed: number;
}): { validators: Validator[]; nextSeed: number } {
  const {
    totalCount,
    playerCount,
    playerConsensusClient,
    playerExecutionClient,
    playerInitialBalanceGwei = MIN_ACTIVATION_BALANCE,
    seed,
  } = params;

  const validators: Validator[] = [];
  let currentSeed = seed;

  for (let i = 0; i < totalCount; i++) {
    const isPlayer = i < playerCount;

    if (isPlayer) {
      validators.push({
        index: i,
        pubkey: makeHexPubkey(i),
        label: `VAL_${String(i).padStart(3, '0')} [YOU]`,
        isPlayer: true,
        cohort: 'honest',
        consensusClient: playerConsensusClient,
        executionClient: playerExecutionClient,
        withdrawalCredentials: '0x01',
        balance: playerInitialBalanceGwei,
        effectiveBalance:
          playerInitialBalanceGwei >= MIN_ACTIVATION_BALANCE
            ? MIN_ACTIVATION_BALANCE
            : playerInitialBalanceGwei,
        slashed: false,
        activationEpoch: 0,
        exitEpoch: FAR_FUTURE_EPOCH,
        withdrawableEpoch: FAR_FUTURE_EPOCH,
        online: true,
        inactivityScore: 0n,
        executionRewardsGwei: 0n,
      });
      continue;
    }

    const r = nextDeterministicRandom(currentSeed);
    currentSeed = r.nextSeed;

    // Assign realistic client shares: ~42% supermajority buggy cohort (subset of prysm),
    // ~48% honest minority clients, ~6% delayed, ~4% adversarial
    let cohort: PeerCohortType = 'honest';
    let consensusClient: ConsensusClientId = 'lighthouse';
    let executionClient: ExecutionClientId = 'nethermind';

    const peerRatio = (i - playerCount) / Math.max(1, totalCount - playerCount);
    if (peerRatio < 0.44) {
      cohort = 'supermajority_buggy';
      consensusClient = 'prysm';
      executionClient = 'geth';
    } else if (peerRatio < 0.68) {
      cohort = 'honest';
      consensusClient = 'lighthouse';
      executionClient = 'reth';
    } else if (peerRatio < 0.84) {
      cohort = 'honest';
      consensusClient = 'teku';
      executionClient = 'nethermind';
    } else if (peerRatio < 0.92) {
      cohort = 'honest';
      consensusClient = 'nimbus';
      executionClient = 'geth';
    } else if (peerRatio < 0.97) {
      cohort = 'delayed';
      consensusClient = 'prysm';
      executionClient = 'geth';
    } else {
      cohort = 'adversarial';
      consensusClient = 'lighthouse';
      executionClient = 'reth';
    }

    validators.push({
      index: i,
      pubkey: makeHexPubkey(i),
      label: `PEER_${String(i).padStart(3, '0')}`,
      isPlayer: false,
      cohort,
      consensusClient,
      executionClient,
      withdrawalCredentials: r.value > 0.7 ? '0x02' : '0x01',
      balance: MIN_ACTIVATION_BALANCE,
      effectiveBalance: MIN_ACTIVATION_BALANCE,
      slashed: false,
      activationEpoch: 0,
      exitEpoch: FAR_FUTURE_EPOCH,
      withdrawableEpoch: FAR_FUTURE_EPOCH,
      online: true,
      inactivityScore: 0n,
      executionRewardsGwei: 0n,
    });
  }

  return { validators, nextSeed: currentSeed };
}

/**
 * Deterministic proposer selection weighted by validator effective balance (EIP-7251 aware).
 * Higher effective balance (0x02 compounding) directly increases block proposal frequency!
 */
export function buildProposerSchedule(
  validators: Validator[],
  epoch: number,
  slotsPerEpoch: number,
  seed: number,
  forcedProposerBySlotOffset?: Map<number, number>
): { schedule: number[]; nextSeed: number } {
  const active = validators.filter(
    (v) => !v.slashed && v.activationEpoch <= epoch && epoch < v.exitEpoch
  );
  const totalWeight = active.reduce((acc, v) => acc + v.effectiveBalance, 0n);

  const schedule: number[] = [];
  let currentSeed = seed + epoch * 101;

  for (let offset = 0; offset < slotsPerEpoch; offset++) {
    const forced = forcedProposerBySlotOffset?.get(offset);
    if (forced !== undefined && validators[forced] && !validators[forced].slashed) {
      schedule.push(forced);
      continue;
    }

    if (active.length === 0 || totalWeight === 0n) {
      schedule.push(0);
      continue;
    }

    const r = nextDeterministicRandom(currentSeed);
    currentSeed = r.nextSeed;
    const target = BigInt(Math.floor(r.value * 1_000_000)) * totalWeight / 1_000_000n;

    let running = 0n;
    let chosen = active[0].index;
    for (const v of active) {
      running += v.effectiveBalance;
      if (running >= target) {
        chosen = v.index;
        break;
      }
    }
    schedule.push(chosen);
  }

  return { schedule, nextSeed: currentSeed };
}

/**
 * Select deterministic Sync Committee indices (weighted by effective balance).
 */
export function selectSyncCommittee(
  validators: Validator[],
  epoch: number,
  size: number,
  seed: number,
  forceIncludeIndex?: number
): { indices: number[]; nextSeed: number } {
  const active = validators.filter(
    (v) => !v.slashed && v.activationEpoch <= epoch && epoch < v.exitEpoch
  );
  const selected = new Set<number>();
  if (
    forceIncludeIndex !== undefined &&
    validators[forceIncludeIndex] &&
    !validators[forceIncludeIndex].slashed
  ) {
    selected.add(forceIncludeIndex);
  }

  let currentSeed = seed + epoch * 313;
  let guard = 0;
  while (selected.size < Math.min(size, active.length) && guard < 1000) {
    const r = nextDeterministicRandom(currentSeed);
    currentSeed = r.nextSeed;
    const pick = active[Math.floor(r.value * active.length)];
    if (pick) selected.add(pick.index);
    guard++;
  }

  return { indices: Array.from(selected).sort((a, b) => a - b), nextSeed: currentSeed };
}
