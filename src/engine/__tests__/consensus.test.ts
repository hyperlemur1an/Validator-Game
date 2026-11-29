import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  BASE_REWARD_FACTOR,
  EFFECTIVE_BALANCE_INCREMENT,
  GWEI_PER_ETH,
  MIN_ACTIVATION_BALANCE,
  MIN_EPOCHS_TO_INACTIVITY_PENALTY,
  MIN_SLASHING_PENALTY_QUOTIENT_ELECTRA,
  SLOTS_PER_EPOCH,
  TIMELY_HEAD_FLAG,
  TIMELY_HEAD_WEIGHT,
  TIMELY_SOURCE_FLAG,
  TIMELY_SOURCE_WEIGHT,
  TIMELY_TARGET_FLAG,
  TIMELY_TARGET_WEIGHT,
  WEIGHT_DENOMINATOR,
} from '../constants';
import {
  computeCorrelatedSlashingPenalty,
  computeFlagDelta,
  computeInactivityLeakPenalty,
  computeInitialSlashingPenalty,
  computeUpdatedEffectiveBalance,
  getBaseReward,
  getBaseRewardPerIncrement,
  integerSquareRoot,
} from '../math';
import {
  createGenesisForkStore,
  GENESIS_ROOT,
  getHead,
  onAttestation,
  onBlock,
  onTick,
  recomputeWeights,
} from '../fork-choice';
import { evaluatePeerDasAvailability, getRequiredCustodyCount } from '../peerdas';
import { createValidatorSet } from '../peers';
import {
  consolidateValidators,
  createGenesisBeaconState,
  processEpoch,
  slashValidator,
  upgradeCredentialsTo0x02,
} from '../state-transition';
import type { BeaconBlock } from '../types';

describe('Ethereum Consensus Spec Math (BigInt Gwei)', () => {
  it('computes exact integer square root matching consensus-specs', () => {
    expect(integerSquareRoot(0n)).toBe(0n);
    expect(integerSquareRoot(1n)).toBe(1n);
    expect(integerSquareRoot(64n)).toBe(8n);
    expect(integerSquareRoot(65n)).toBe(8n);
    expect(integerSquareRoot(2_048_000_000_000n)).toBe(1_431_083n);
  });

  it('matches spec base reward and source/target/head flag payouts', () => {
    const totalActive = 64n * MIN_ACTIVATION_BALANCE; // 2,048 ETH in Gwei
    const expectedPerInc =
      (EFFECTIVE_BALANCE_INCREMENT * BASE_REWARD_FACTOR) / integerSquareRoot(totalActive);
    expect(getBaseRewardPerIncrement(totalActive)).toBe(expectedPerInc);

    const baseReward = getBaseReward(MIN_ACTIVATION_BALANCE, totalActive);
    expect(baseReward).toBe(32n * expectedPerInc);

    const totalInc = totalActive / EFFECTIVE_BALANCE_INCREMENT;

    // Timely source / target / head at 100% participation
    const srcReward = computeFlagDelta({
      baseReward,
      weight: TIMELY_SOURCE_WEIGHT,
      attested: true,
      inInactivityLeak: false,
      isHeadFlag: false,
      unslashedParticipatingIncrements: totalInc,
      totalActiveIncrements: totalInc,
    });
    const tgtReward = computeFlagDelta({
      baseReward,
      weight: TIMELY_TARGET_WEIGHT,
      attested: true,
      inInactivityLeak: false,
      isHeadFlag: false,
      unslashedParticipatingIncrements: totalInc,
      totalActiveIncrements: totalInc,
    });
    const headReward = computeFlagDelta({
      baseReward,
      weight: TIMELY_HEAD_WEIGHT,
      attested: true,
      inInactivityLeak: false,
      isHeadFlag: true,
      unslashedParticipatingIncrements: totalInc,
      totalActiveIncrements: totalInc,
    });

    expect(srcReward).toBe((baseReward * 14n) / WEIGHT_DENOMINATOR);
    expect(tgtReward).toBe((baseReward * 26n) / WEIGHT_DENOMINATOR);
    expect(headReward).toBe((baseReward * 14n) / WEIGHT_DENOMINATOR);

    // Missing head incurs ZERO penalty; missing source or target incurs exact negative penalty
    const missedHead = computeFlagDelta({
      baseReward,
      weight: TIMELY_HEAD_WEIGHT,
      attested: false,
      inInactivityLeak: false,
      isHeadFlag: true,
      unslashedParticipatingIncrements: totalInc,
      totalActiveIncrements: totalInc,
    });
    const missedSource = computeFlagDelta({
      baseReward,
      weight: TIMELY_SOURCE_WEIGHT,
      attested: false,
      inInactivityLeak: false,
      isHeadFlag: false,
      unslashedParticipatingIncrements: totalInc,
      totalActiveIncrements: totalInc,
    });
    const missedTarget = computeFlagDelta({
      baseReward,
      weight: TIMELY_TARGET_WEIGHT,
      attested: false,
      inInactivityLeak: false,
      isHeadFlag: false,
      unslashedParticipatingIncrements: totalInc,
      totalActiveIncrements: totalInc,
    });

    expect(missedHead).toBe(0n);
    expect(missedSource).toBe(-((baseReward * 14n) / WEIGHT_DENOMINATOR));
    expect(missedTarget).toBe(-((baseReward * 26n) / WEIGHT_DENOMINATOR));

    // During inactivity leak, online validators receive 0 attestation reward (stay flat)
    const leakOnline = computeFlagDelta({
      baseReward,
      weight: TIMELY_TARGET_WEIGHT,
      attested: true,
      inInactivityLeak: true,
      isHeadFlag: false,
      unslashedParticipatingIncrements: totalInc,
      totalActiveIncrements: totalInc,
    });
    expect(leakOnline).toBe(0n);
  });

  it('enforces strict -0.25 ETH downward and +1.25 ETH upward Effective Balance hysteresis', () => {
    const eb32 = 32n * GWEI_PER_ETH;
    const eb31 = 31n * GWEI_PER_ETH;

    // Exactly 31.75 ETH does NOT trigger downward drop
    const atBoundaryDown = computeUpdatedEffectiveBalance(
      31_750_000_000n,
      eb32,
      '0x01'
    );
    expect(atBoundaryDown.changed).toBe(false);
    expect(atBoundaryDown.nextEffectiveBalance).toBe(eb32);

    // 1 Gwei below 31.75 ETH triggers drop to 31 ETH
    const belowBoundaryDown = computeUpdatedEffectiveBalance(
      31_749_999_999n,
      eb32,
      '0x01'
    );
    expect(belowBoundaryDown.changed).toBe(true);
    expect(belowBoundaryDown.direction).toBe('DOWN');
    expect(belowBoundaryDown.nextEffectiveBalance).toBe(eb31);

    // Recovery from 31 ETH: exactly 32.25 ETH stays at 31 ETH
    const atBoundaryUp = computeUpdatedEffectiveBalance(
      32_250_000_000n,
      eb31,
      '0x01'
    );
    expect(atBoundaryUp.changed).toBe(false);
    expect(atBoundaryUp.nextEffectiveBalance).toBe(eb31);

    // 1 Gwei above 32.25 ETH rises back to 32 ETH
    const aboveBoundaryUp = computeUpdatedEffectiveBalance(
      32_250_000_001n,
      eb31,
      '0x01'
    );
    expect(aboveBoundaryUp.changed).toBe(true);
    expect(aboveBoundaryUp.direction).toBe('UP');
    expect(aboveBoundaryUp.nextEffectiveBalance).toBe(eb32);

    // 0x01 caps effective balance at 32 ETH even at 40 ETH balance
    const cap0x01 = computeUpdatedEffectiveBalance(40n * GWEI_PER_ETH, eb32, '0x01');
    expect(cap0x01.nextEffectiveBalance).toBe(eb32);

    // 0x02 compounds beyond 32 ETH up to 2,048 ETH
    const compound0x02 = computeUpdatedEffectiveBalance(
      65_500_000_000n,
      64n * GWEI_PER_ETH,
      '0x02'
    );
    expect(compound0x02.changed).toBe(true);
    expect(compound0x02.nextEffectiveBalance).toBe(65n * GWEI_PER_ETH);

    const max0x02 = computeUpdatedEffectiveBalance(
      3_000n * GWEI_PER_ETH,
      64n * GWEI_PER_ETH,
      '0x02'
    );
    expect(max0x02.nextEffectiveBalance).toBe(2_048n * GWEI_PER_ETH);
  });
});

describe('LMD-GHOST Fork Choice & Proposer Boost (4-Second Cliff)', () => {
  const mkDas = (available: boolean) => ({
    totalColumns: 128,
    availableColumns: available ? Array.from({ length: 128 }, (_, i) => i) : [],
    missingColumns: available ? [] : [0, 1, 2, 3],
    custodyRequired: [0, 1, 2, 3],
    custodyAvailable: available ? [0, 1, 2, 3] : [],
    custodyMissing: available ? [] : [0, 1, 2, 3],
    sampledColumns: [0, 1],
    isDataAvailable: available,
    bandwidthSaturated: false,
    blobCount: 4,
  });

  it('grants Proposer Boost for timely block (<4s) and withholds it for late block (>=4s), enabling 1-slot reorg', () => {
    const { validators } = createValidatorSet({
      totalCount: 64,
      playerCount: 1,
      playerConsensusClient: 'lighthouse',
      playerExecutionClient: 'geth',
      seed: 100,
    });
    const store = createGenesisForkStore();

    // Slot 1: Late block arrives at 4.4s -> receives ZERO proposer boost
    onTick(store, 1, 4.4);
    const lateBlock: BeaconBlock = {
      root: '0x0001_late',
      parentRoot: GENESIS_ROOT,
      slot: 1,
      epoch: 0,
      proposerIndex: 1,
      arrivalTimeSec: 4.4,
      buildSource: 'mev_boost',
      executionValueGwei: 10n,
      peerDas: mkDas(true),
    };
    const lateRes = onBlock(store, lateBlock, validators);
    expect(lateRes.grantedBoost).toBe(false);
    expect(lateRes.boostWeight).toBe(0n);

    // Only 2 validators attested to the late block (64 ETH)
    onAttestation(store, {
      slot: 1,
      epoch: 0,
      validatorIndex: 1,
      beaconBlockRoot: lateBlock.root,
      source: { epoch: 0, root: GENESIS_ROOT },
      target: { epoch: 0, root: lateBlock.root },
      inclusionDelay: 1,
      broadcastTimeSec: 4.5,
    });
    onAttestation(store, {
      slot: 1,
      epoch: 0,
      validatorIndex: 2,
      beaconBlockRoot: lateBlock.root,
      source: { epoch: 0, root: GENESIS_ROOT },
      target: { epoch: 0, root: lateBlock.root },
      inclusionDelay: 1,
      broadcastTimeSec: 4.5,
    });
    recomputeWeights(store, validators);
    expect(getHead(store)).toBe(lateBlock.root);

    // Slot 2: Honest timely proposer builds directly on GENESIS_ROOT at 1.2s (< 4.0s)
    // Committee weight = 2048 ETH / 8 = 256 ETH; 40% Proposer Boost = 102.4 ETH > 64 ETH!
    onTick(store, 2, 1.2);
    const timelyReorgBlock: BeaconBlock = {
      root: '0x0002_timely',
      parentRoot: GENESIS_ROOT,
      slot: 2,
      epoch: 0,
      proposerIndex: 3,
      arrivalTimeSec: 1.2,
      buildSource: 'local',
      executionValueGwei: 10n,
      peerDas: mkDas(true),
    };
    const timelyRes = onBlock(store, timelyReorgBlock, validators);
    expect(timelyRes.grantedBoost).toBe(true);
    expect(timelyRes.boostWeight).toBe(102_400_000_000n); // 102.4 ETH

    // Timely block flips LMD-GHOST head -> genuine 1-slot reorg!
    expect(getHead(store)).toBe(timelyReorgBlock.root);
    expect(store.nodes.get(timelyReorgBlock.root)?.isCanonical).toBe(true);
    expect(store.nodes.get(lateBlock.root)?.isCanonical).toBe(false);
  });
});

describe('Casper FFG Finality & Quadratic Inactivity Leak', () => {
  it('halts finality when >1/3 offline, activates Inactivity Leak after 4 epochs, drains offline quadratically while online stays flat, and recovers finality', () => {
    const { validators, nextSeed } = createValidatorSet({
      totalCount: 64,
      playerCount: 1,
      playerConsensusClient: 'lighthouse',
      playerExecutionClient: 'geth',
      seed: 555,
    });
    const { state, nextSeed: s2 } = createGenesisBeaconState({
      validators,
      seed: nextSeed,
    });
    let seed = s2;

    // 42% (27 validators) go offline; 58% (37 validators incl player 0) stay online
    const offlineIndices = new Set(Array.from({ length: 27 }, (_, k) => k + 1));

    const runEpochWithParticipation = () => {
      for (let i = 0; i < state.validators.length; i++) {
        if (!offlineIndices.has(i)) {
          state.currentEpochParticipation[i] =
            TIMELY_SOURCE_FLAG | TIMELY_TARGET_FLAG | TIMELY_HEAD_FLAG;
        } else {
          state.currentEpochParticipation[i] = 0;
        }
      }
      const res = processEpoch(state, seed);
      seed = res.nextSeed;
      state.slot += SLOTS_PER_EPOCH;
      state.epoch += 1;
    };

    // Epochs 0..3: finality does not advance; leak not active until epochsSinceFinality > 4
    for (let e = 0; e < MIN_EPOCHS_TO_INACTIVITY_PENALTY; e++) {
      runEpochWithParticipation();
      expect(state.finalizedCheckpoint.epoch).toBe(0);
      expect(state.inInactivityLeak).toBe(false);
    }

    // Epoch 4 completes -> epochsSinceFinality becomes 5 > 4 -> Inactivity Leak activates!
    const playerBalBeforeLeak = state.validators[0].balance;
    const offlineVal = state.validators[1];
    const offlineBalBeforeLeak = offlineVal.balance;

    runEpochWithParticipation();
    expect(state.inInactivityLeak).toBe(true);
    // Online validator stayed flat during leak (0 attestation reward, 0 leak penalty)
    expect(state.validators[0].balance).toBe(playerBalBeforeLeak);
    // Offline validator started losing stake
    const lossEpoch1 = offlineBalBeforeLeak - offlineVal.balance;
    expect(lossEpoch1).toBeGreaterThan(0n);

    // Next leak epoch: quadratic acceleration -> loss increases strictly!
    const offlineBalAfter1 = offlineVal.balance;
    runEpochWithParticipation();
    const lossEpoch2 = offlineBalAfter1 - offlineVal.balance;
    expect(lossEpoch2).toBeGreaterThan(lossEpoch1);
    expect(state.validators[0].balance).toBe(playerBalBeforeLeak);

    // Direct math check on computeInactivityLeakPenalty quadratic scaling
    expect(computeInactivityLeakPenalty(32n * GWEI_PER_ETH, 8n)).toBe(
      2n * computeInactivityLeakPenalty(32n * GWEI_PER_ETH, 4n)
    );

    // Continue leak epochs until offline effective balances drain enough for online weight >= 2/3 & finality restores!
    let recovered = false;
    for (let i = 0; i < 16; i++) {
      runEpochWithParticipation();
      if (state.finalizedCheckpoint.epoch > 0 && !state.inInactivityLeak) {
        recovered = true;
        break;
      }
    }
    expect(recovered).toBe(true);
    expect(state.finalizedCheckpoint.epoch).toBeGreaterThan(0);
    expect(offlineVal.effectiveBalance).toBeLessThan(MIN_ACTIVATION_BALANCE);
  });
});

describe('Pectra (Electra) Slashing & EIP-7251 Compounding', () => {
  it('scales correlated slashing from minimal 1/4096 initial penalty up to 100% wipeout at >= 1/3 slashed', () => {
    const eb = 32n * GWEI_PER_ETH;
    const init = computeInitialSlashingPenalty(eb);
    expect(init.initialPenalty).toBe(eb / MIN_SLASHING_PENALTY_QUOTIENT_ELECTRA); // 7,812,500 Gwei
    expect(init.proposerReward).toBe(init.whistleblowerReward / 8n);
    expect(init.proposerReward + init.whistleblowerNetReward).toBe(
      init.whistleblowerReward
    );

    // Isolated mistake on a large active validator set (1 out of 10,000 validators):
    // 3 * (1/10,000) * 32 ETH = 0.0096 ETH (9,600,000 Gwei) — minimal vs 100% wipeout
    const isolated = computeCorrelatedSlashingPenalty(
      eb,
      eb,
      10_000n * eb
    );
    expect(isolated.correlationPenalty).toBe(9_600_000n);
    // At 1,000,000 mainnet validators, 1 isolated slash has < 0.0001 ETH correlation penalty
    const mainnetIsolated = computeCorrelatedSlashingPenalty(eb, eb, 1_000_000n * eb);
    expect(mainnetIsolated.correlationPenalty).toBeLessThan(100_000n);

    // 10% of network slashed -> 3 * 10% = 30% of effective balance wiped
    const tenPct = computeCorrelatedSlashingPenalty(eb, 10n * eb, 100n * eb);
    expect(tenPct.correlationPenalty).toBe((eb * 30n) / 100n);

    // >= 1/3 (35%) of network slashed -> 100% of effective balance wiped out!
    const massSlash = computeCorrelatedSlashingPenalty(eb, 35n * eb, 100n * eb);
    expect(massSlash.correlationPenalty).toBe(eb);

    // Verify slashValidator applies penalties, whistleblower reward, and forced exit
    const { validators, nextSeed } = createValidatorSet({
      totalCount: 64,
      playerCount: 1,
      playerConsensusClient: 'lighthouse',
      playerExecutionClient: 'geth',
      seed: 777,
    });
    const { state } = createGenesisBeaconState({ validators, seed: nextSeed });
    const wbBefore = state.validators[1].balance;

    const res = slashValidator({
      state,
      slashedIndex: 0,
      offense: 'DOUBLE_VOTE',
      proposerIndex: 1,
      whistleblowerIndex: 1,
      simulatedCorrelatedPct: 35,
      applyCorrelationImmediately: true,
    });
    expect(state.validators[0].slashed).toBe(true);
    expect(res.record.initialPenaltyGwei).toBe(eb / 4096n);
    expect(res.record.correlationPenaltyGwei).toBeGreaterThanOrEqual(eb - eb / 4096n);
    expect(state.validators[0].balance).toBe(0n);
    expect(state.validators[1].balance).toBe(wbBefore + init.whistleblowerReward);
  });

  it('supports EIP-7251 0x02 upgrade and validator consolidation', () => {
    const { validators, nextSeed } = createValidatorSet({
      totalCount: 64,
      playerCount: 2,
      playerConsensusClient: 'lighthouse',
      playerExecutionClient: 'reth',
      seed: 888,
    });
    const { state } = createGenesisBeaconState({ validators, seed: nextSeed });

    upgradeCredentialsTo0x02(state, 0);
    expect(state.validators[0].withdrawalCredentials).toBe('0x02');

    consolidateValidators(state, 1, 0);
    expect(state.validators[0].balance).toBe(64n * GWEI_PER_ETH);
    expect(state.validators[0].effectiveBalance).toBe(64n * GWEI_PER_ETH);
    expect(state.validators[1].balance).toBe(0n);
    expect(state.validators[1].effectiveBalance).toBe(0n);
  });
});

describe('Fusaka (Fulu) PeerDAS Data Column Custody & Sampling', () => {
  it('scales custody columns with stake (4 -> 8 -> 128 supernode) and flags missing custody columns as unavailable', () => {
    expect(getRequiredCustodyCount(32n * GWEI_PER_ETH, false)).toBe(4);
    expect(getRequiredCustodyCount(64n * GWEI_PER_ETH, false)).toBe(8);
    expect(getRequiredCustodyCount(32n * GWEI_PER_ETH, true)).toBe(128);

    const healthy = evaluatePeerDasAvailability({
      slot: 4,
      epoch: 0,
      validatorIndex: 0,
      effectiveBalanceGwei: 32n * GWEI_PER_ETH,
      supernodeMode: false,
      blobCount: 6,
      withheldColumnCount: 0,
      bandwidthCapMbps: 100,
      peerCount: 48,
    });
    expect(healthy.status.isDataAvailable).toBe(true);
    expect(healthy.status.custodyMissing).toHaveLength(0);

    const withheld = evaluatePeerDasAvailability({
      slot: 4,
      epoch: 0,
      validatorIndex: 0,
      effectiveBalanceGwei: 32n * GWEI_PER_ETH,
      supernodeMode: false,
      blobCount: 16,
      withheldColumnCount: 12,
      forceCustodyWithhold: true,
      bandwidthCapMbps: 100,
      peerCount: 48,
    });
    expect(withheld.status.isDataAvailable).toBe(false);
    expect(withheld.status.custodyMissing.length).toBeGreaterThanOrEqual(2);

    // Bandwidth saturation also marks PeerDAS unavailable
    const bwSaturated = evaluatePeerDasAvailability({
      slot: 4,
      epoch: 0,
      validatorIndex: 0,
      effectiveBalanceGwei: 32n * GWEI_PER_ETH,
      supernodeMode: true,
      blobCount: 16,
      withheldColumnCount: 0,
      bandwidthCapMbps: 20, // way too low for 128-col supernode
      peerCount: 48,
    });
    expect(bwSaturated.status.bandwidthSaturated).toBe(true);
    expect(bwSaturated.status.isDataAvailable).toBe(false);
  });
});

describe('Pure Engine Isolation & Performance', () => {
  it('contains ZERO React, Next, DOM, or external network imports in src/engine/', () => {
    const engineDir = path.resolve(__dirname, '..');
    const files = fs
      .readdirSync(engineDir)
      .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));

    for (const file of files) {
      const content = fs.readFileSync(path.join(engineDir, file), 'utf-8');
      expect(content).not.toMatch(/from\s+['"]react['"]/);
      expect(content).not.toMatch(/from\s+['"]next/);
      expect(content).not.toMatch(/\bfetch\s*\(/);
      expect(content).not.toMatch(/\bwindow\.[a-zA-Z_]/);
      expect(content).not.toMatch(/\bdocument\.[a-zA-Z_]/);
    }
  });
});
