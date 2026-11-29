/**
 * Ethereum Consensus Spec State Transition Function (Pectra / Electra + Fusaka / Fulu)
 * Pure TypeScript, deterministic bigint Gwei math, ZERO React/DOM imports.
 */

import {
  EFFECTIVE_BALANCE_INCREMENT,
  EJECTION_BALANCE,
  EPOCHS_PER_SLASHINGS_VECTOR,
  EPOCHS_PER_SYNC_COMMITTEE_PERIOD,
  FAR_FUTURE_EPOCH,
  INACTIVITY_PENALTY_QUOTIENT_BELLATRIX,
  INACTIVITY_PENALTY_QUOTIENT_MINIMAL_SIM,
  INACTIVITY_PENALTY_SCALE_FACTOR,
  INACTIVITY_SCORE_BIAS,
  INACTIVITY_SCORE_RECOVERY_RATE,
  MAX_EFFECTIVE_BALANCE_0X01,
  MIN_ACTIVATION_BALANCE,
  MIN_EPOCHS_TO_INACTIVITY_PENALTY,
  MIN_SLASHING_PENALTY_QUOTIENT_ELECTRA,
  MIN_VALIDATOR_WITHDRAWABILITY_DELAY,
  PROPORTIONAL_SLASHING_MULTIPLIER_BELLATRIX,
  SLOTS_PER_EPOCH,
  SYNC_COMMITTEE_SIZE,
  TIMELY_HEAD_FLAG,
  TIMELY_HEAD_WEIGHT,
  TIMELY_SOURCE_FLAG,
  TIMELY_SOURCE_WEIGHT,
  TIMELY_TARGET_FLAG,
  TIMELY_TARGET_WEIGHT,
  WEIGHT_DENOMINATOR,
} from './constants';
import { GENESIS_ROOT } from './fork-choice';
import {
  computeCorrelatedSlashingPenalty,
  computeEpochAtSlot,
  computeFlagDelta,
  computeInactivityLeakPenalty,
  computeInitialSlashingPenalty,
  computeProposerAttestationReward,
  computeSyncCommitteeSlotRewards,
  computeUpdatedEffectiveBalance,
  formatGweiToEth,
  formatSignedGweiToEth,
  getBaseReward,
  getBaseRewardPerIncrement,
  getTotalActiveBalance,
  isActiveValidator,
  isSlashableValidator,
} from './math';
import { buildProposerSchedule, selectSyncCommittee } from './peers';
import type {
  Attestation,
  BeaconBlock,
  BeaconState,
  Checkpoint,
  SlashingOffense,
  SlashingRecord,
  SpecTraceEntry,
  Validator,
} from './types';

export function createGenesisBeaconState(params: {
  validators: Validator[];
  initialWalletGwei?: bigint;
  seed: number;
  forcePlayerInSyncCommittee?: boolean;
  forcedEpoch0Proposers?: Map<number, number>;
}): { state: BeaconState; nextSeed: number } {
  const {
    validators,
    initialWalletGwei = 0n,
    seed,
    forcePlayerInSyncCommittee = false,
    forcedEpoch0Proposers,
  } = params;

  const genesisCp: Checkpoint = { epoch: 0, root: GENESIS_ROOT };
  const proposerRes = buildProposerSchedule(
    validators,
    0,
    SLOTS_PER_EPOCH,
    seed,
    forcedEpoch0Proposers
  );
  const syncRes = selectSyncCommittee(
    validators,
    0,
    SYNC_COMMITTEE_SIZE,
    proposerRes.nextSeed,
    forcePlayerInSyncCommittee ? 0 : undefined
  );

  const canonicalRootsBySlot = new Map<number, string>();
  canonicalRootsBySlot.set(0, GENESIS_ROOT);

  const state: BeaconState = {
    slot: 0,
    epoch: 0,
    validators,
    previousEpochParticipation: new Array(validators.length).fill(0),
    currentEpochParticipation: new Array(validators.length).fill(0),
    justificationBits: [true, false, false, false],
    previousJustifiedCheckpoint: genesisCp,
    currentJustifiedCheckpoint: genesisCp,
    finalizedCheckpoint: genesisCp,
    slashings: new Array<bigint>(EPOCHS_PER_SLASHINGS_VECTOR).fill(0n),
    syncCommitteeIndices: syncRes.indices,
    proposerSchedule: proposerRes.schedule,
    blocks: new Map(),
    canonicalRootsBySlot,
    playerWalletGwei: initialWalletGwei,
    inInactivityLeak: false,
    epochsSinceFinality: 0,
    healthMetrics: {
      localBlocksBuilt: 0,
      mevBlocksBuilt: 0,
      timelyAttestations: 0,
      missedAttestations: 0,
      invalidBlocksRejected: 0,
      invalidBlocksAttested: 0,
      slashingEvents: 0,
      clientDiversityBonus: 0,
      supernodeActive: false,
    },
  };

  return { state, nextSeed: syncRes.nextSeed };
}

/**
 * Safely decrease a validator's balance in Gwei (clamped at 0n, matching `decrease_balance`).
 */
export function decreaseBalance(validator: Validator, delta: bigint): bigint {
  if (delta <= 0n) return 0n;
  const actual = delta > validator.balance ? validator.balance : delta;
  validator.balance -= actual;
  return actual;
}

/**
 * Increase a validator's balance in Gwei (`increase_balance`).
 */
export function increaseBalance(validator: Validator, delta: bigint): void {
  if (delta <= 0n) return;
  validator.balance += delta;
}

/**
 * Process a block at `state.slot`, applying attestation participation flags,
 * proposer attestation inclusion rewards, sync committee slot rewards/penalties,
 * and execution-layer fee accounting.
 */
export function processBlock(params: {
  state: BeaconState;
  block: BeaconBlock;
  attestations: Attestation[];
  canonicalHeadRoot: string;
  syncCommitteeSignerIndices: number[];
  isCanonicalBlock: boolean;
}): SpecTraceEntry[] {
  const {
    state,
    block,
    attestations,
    canonicalHeadRoot,
    syncCommitteeSignerIndices,
    isCanonicalBlock,
  } = params;

  const traces: SpecTraceEntry[] = [];
  state.blocks.set(block.root, block);
  if (isCanonicalBlock) {
    state.canonicalRootsBySlot.set(block.slot, block.root);
  }

  const totalActiveBalance = getTotalActiveBalance(state.validators, state.epoch);
  const proposer = state.validators[block.proposerIndex];

  // 1. Process Attestations included in this block
  let proposerRewardNumerator = 0n;

  for (const att of attestations) {
    const validator = state.validators[att.validatorIndex];
    if (!validator || !isActiveValidator(validator, state.epoch) || validator.slashed) {
      continue;
    }

    const baseReward = getBaseReward(validator.effectiveBalance, totalActiveBalance);
    const flagsArray =
      att.target.epoch === state.epoch
        ? state.currentEpochParticipation
        : state.previousEpochParticipation;

    let currentMask = flagsArray[att.validatorIndex] ?? 0;
    let newlySetWeight = 0n;

    // Timely Source: source matches justified checkpoint and inclusion delay <= 5 (sqrt(SLOTS_PER_EPOCH) rounded up / minimal)
    const sourceCorrect =
      att.source.epoch === state.currentJustifiedCheckpoint.epoch ||
      att.source.epoch === state.previousJustifiedCheckpoint.epoch;
    if (sourceCorrect && att.inclusionDelay <= 5 && (currentMask & TIMELY_SOURCE_FLAG) === 0) {
      currentMask |= TIMELY_SOURCE_FLAG;
      newlySetWeight += TIMELY_SOURCE_WEIGHT;
    }

    // Timely Target: target epoch matches current/previous epoch and inclusion delay <= SLOTS_PER_EPOCH
    const targetCorrect =
      att.target.epoch === state.epoch || att.target.epoch === state.epoch - 1;
    if (
      targetCorrect &&
      att.inclusionDelay <= SLOTS_PER_EPOCH &&
      (currentMask & TIMELY_TARGET_FLAG) === 0
    ) {
      currentMask |= TIMELY_TARGET_FLAG;
      newlySetWeight += TIMELY_TARGET_WEIGHT;
    }

    // Timely Head: voted for canonical head with inclusion delay === 1
    const headCorrect = att.beaconBlockRoot === canonicalHeadRoot;
    if (headCorrect && att.inclusionDelay === 1 && (currentMask & TIMELY_HEAD_FLAG) === 0) {
      currentMask |= TIMELY_HEAD_FLAG;
      newlySetWeight += TIMELY_HEAD_WEIGHT;
    }

    flagsArray[att.validatorIndex] = currentMask;
    if (newlySetWeight > 0n) {
      proposerRewardNumerator += baseReward * newlySetWeight;
    }
  }

  // Pay consensus proposer reward for including attestations (only if block stays canonical)
  const proposerAttReward = isCanonicalBlock
    ? computeProposerAttestationReward(proposerRewardNumerator)
    : 0n;

  if (proposer && isCanonicalBlock && proposerAttReward > 0n) {
    increaseBalance(proposer, proposerAttReward);
    if (proposer.isPlayer) {
      traces.push({
        id: `prop-att-${block.slot}`,
        slot: block.slot,
        epoch: state.epoch,
        specFunction: 'process_attestation (proposer_reward)',
        category: 'REWARD',
        deltaGwei: proposerAttReward,
        formulaText: `proposer_reward = sum(base_reward * flag_weight) / 448 = ${proposerRewardNumerator.toString()} / 448 = +${formatGweiToEth(proposerAttReward, 6)} ETH`,
        beginnerSummary: `Your proposed block at Slot ${block.slot} packaged ${attestations.length} peer attestations, earning you a consensus proposer tip of +${formatGweiToEth(proposerAttReward, 6)} ETH.`,
      });
    }
  }

  // Credit Execution Layer priority fees / MEV to proposer wallet if canonical
  if (proposer && isCanonicalBlock && block.executionValueGwei > 0n) {
    proposer.executionRewardsGwei += block.executionValueGwei;
    if (proposer.isPlayer) {
      state.playerWalletGwei += block.executionValueGwei;
    }
  }

  // 2. Process Sync Committee Rewards & Penalties (per slot!)
  const { participantReward, proposerRewardPerParticipant } =
    computeSyncCommitteeSlotRewards(totalActiveBalance);
  const signerSet = new Set(syncCommitteeSignerIndices);
  let syncProposerTotal = 0n;

  for (const idx of state.syncCommitteeIndices) {
    const v = state.validators[idx];
    if (!v || !isActiveValidator(v, state.epoch)) continue;
    const signed = signerSet.has(idx) && isCanonicalBlock;

    if (signed) {
      increaseBalance(v, participantReward);
      syncProposerTotal += proposerRewardPerParticipant;
      if (v.isPlayer) {
        traces.push({
          id: `sync-reward-${block.slot}-${idx}`,
          slot: block.slot,
          epoch: state.epoch,
          specFunction: 'process_sync_aggregate (REWARD)',
          category: 'REWARD',
          deltaGwei: participantReward,
          formulaText: `participant_reward = (total_base_rewards * 2/64) / ${SLOTS_PER_EPOCH} / ${SYNC_COMMITTEE_SIZE} = +${formatGweiToEth(participantReward, 6)} ETH`,
          beginnerSummary: `Sync Committee duty signed on Slot ${block.slot}! Light clients rely on your signature, earning an elevated per-slot bonus of +${formatGweiToEth(participantReward, 6)} ETH.`,
        });
      }
    } else if (isCanonicalBlock) {
      const lost = decreaseBalance(v, participantReward);
      if (v.isPlayer) {
        traces.push({
          id: `sync-miss-${block.slot}-${idx}`,
          slot: block.slot,
          epoch: state.epoch,
          specFunction: 'process_sync_aggregate (PENALTY)',
          category: 'PENALTY',
          deltaGwei: -lost,
          formulaText: `missed_sync_penalty = -participant_reward = -${formatGweiToEth(lost, 6)} ETH`,
          beginnerSummary: `Missed a Sync Committee signature at Slot ${block.slot}! Sync committee misses hurt every single slot (-${formatGweiToEth(lost, 6)} ETH).`,
        });
      }
    }
  }

  if (proposer && isCanonicalBlock && syncProposerTotal > 0n) {
    increaseBalance(proposer, syncProposerTotal);
  }

  return traces;
}

/**
 * Spec: `process_justification_and_finalization(state)`
 * Evaluates Casper FFG 2/3 supermajority checkpoints and updates finality + inactivity leak flag.
 */
export function processJustificationAndFinalization(state: BeaconState): SpecTraceEntry[] {
  const traces: SpecTraceEntry[] = [];
  const currentEpoch = state.epoch;
  const totalActiveBalance = getTotalActiveBalance(state.validators, currentEpoch);

  let prevTargetBalance = 0n;
  let currTargetBalance = 0n;

  for (let i = 0; i < state.validators.length; i++) {
    const v = state.validators[i];
    if (v.slashed || !isActiveValidator(v, currentEpoch)) continue;
    if ((state.previousEpochParticipation[i] & TIMELY_TARGET_FLAG) !== 0) {
      prevTargetBalance += v.effectiveBalance;
    }
    if ((state.currentEpochParticipation[i] & TIMELY_TARGET_FLAG) !== 0) {
      currTargetBalance += v.effectiveBalance;
    }
  }

  const oldPrevJustified = { ...state.previousJustifiedCheckpoint };
  const oldCurrJustified = { ...state.currentJustifiedCheckpoint };
  const oldFinalized = { ...state.finalizedCheckpoint };

  state.previousJustifiedCheckpoint = oldCurrJustified;

  // Shift justification_bits right by 1
  const bits: [boolean, boolean, boolean, boolean] = [
    false,
    state.justificationBits[0],
    state.justificationBits[1],
    state.justificationBits[2],
  ];

  const prevEpochRoot =
    state.canonicalRootsBySlot.get(Math.max(0, (currentEpoch - 1) * SLOTS_PER_EPOCH)) ??
    oldCurrJustified.root;
  const currEpochRoot =
    state.canonicalRootsBySlot.get(currentEpoch * SLOTS_PER_EPOCH) ??
    Array.from(state.canonicalRootsBySlot.values()).pop() ??
    GENESIS_ROOT;

  if (currentEpoch >= 1 && prevTargetBalance * 3n >= totalActiveBalance * 2n) {
    state.currentJustifiedCheckpoint = { epoch: currentEpoch - 1, root: prevEpochRoot };
    bits[1] = true;
  }

  const currJustifiedNow = currTargetBalance * 3n >= totalActiveBalance * 2n;
  if (currJustifiedNow) {
    state.currentJustifiedCheckpoint = { epoch: currentEpoch, root: currEpochRoot };
    bits[0] = true;
  }

  // Casper FFG Finalization Rules (4 exact cases)
  if (bits[1] && bits[2] && bits[3] && oldPrevJustified.epoch + 3 === currentEpoch) {
    state.finalizedCheckpoint = oldPrevJustified;
  }
  if (bits[1] && bits[2] && oldPrevJustified.epoch + 2 === currentEpoch) {
    state.finalizedCheckpoint = oldPrevJustified;
  }
  if (bits[0] && bits[1] && bits[2] && oldCurrJustified.epoch + 2 === currentEpoch) {
    state.finalizedCheckpoint = oldCurrJustified;
  }
  if (bits[0] && bits[1] && oldCurrJustified.epoch + 1 === currentEpoch) {
    state.finalizedCheckpoint = oldCurrJustified;
  }

  state.justificationBits = bits;

  const nextEpoch = currentEpoch + 1;
  state.epochsSinceFinality = Math.max(0, nextEpoch - state.finalizedCheckpoint.epoch);
  const wasInLeak = state.inInactivityLeak;
  state.inInactivityLeak = state.epochsSinceFinality > MIN_EPOCHS_TO_INACTIVITY_PENALTY;

  const targetPct = Number((currTargetBalance * 10000n) / totalActiveBalance) / 100;
  const finalizedAdvanced = state.finalizedCheckpoint.epoch > oldFinalized.epoch;

  traces.push({
    id: `ffg-epoch-${currentEpoch}`,
    slot: state.slot,
    epoch: currentEpoch,
    specFunction: 'process_justification_and_finalization (Casper FFG)',
    category: 'FINALITY',
    deltaGwei: 0n,
    formulaText: `target_stake = ${formatGweiToEth(currTargetBalance, 0)} / ${formatGweiToEth(totalActiveBalance, 0)} ETH (${targetPct.toFixed(1)}% vs 66.7% 2/3 threshold) | justified=E${state.currentJustifiedCheckpoint.epoch} | finalized=E${state.finalizedCheckpoint.epoch} | unfinalized_gap=${state.epochsSinceFinality}`,
    beginnerSummary: finalizedAdvanced
      ? `Casper FFG FINALIZED Epoch ${state.finalizedCheckpoint.epoch}! Over 2/3 of active ETH (${targetPct.toFixed(1)}%) agreed on two consecutive checkpoints — those blocks can never be reverted without burning 1/3 of Ethereum.`
      : state.inInactivityLeak
      ? `INACTIVITY LEAK ACTIVE (${state.epochsSinceFinality} epochs without finality, target stake ${targetPct.toFixed(1)}% < 66.7%)! Offline validators now suffer quadratic balance drain until online stake regains 2/3 supermajority.`
      : currJustifiedNow
      ? `Epoch ${currentEpoch} reached ${targetPct.toFixed(1)}% (>= 2/3) and is JUSTIFIED. One more justified epoch will finalize it!`
      : `Epoch ${currentEpoch} only reached ${targetPct.toFixed(1)}% (< 66.7% needed). Justification stalled (${state.epochsSinceFinality}/4 epochs until Inactivity Leak).`,
    mainnetNote:
      '1 Minimal Epoch (8 slots) corresponds to 1 Mainnet Epoch (32 slots / 6.4 minutes). Mainnet finality normally completes in 2 epochs (~12.8 minutes).',
  });

  if (wasInLeak && !state.inInactivityLeak) {
    traces.push({
      id: `leak-recovered-${currentEpoch}`,
      slot: state.slot,
      epoch: currentEpoch,
      specFunction: 'is_in_inactivity_leak -> FALSE',
      category: 'FINALITY',
      deltaGwei: 0n,
      formulaText: `epochs_since_finality = ${state.epochsSinceFinality} <= ${MIN_EPOCHS_TO_INACTIVITY_PENALTY} -> LEAK ENDED`,
      beginnerSummary:
        'Finality has been restored! The Inactivity Leak has turned off, and normal attestation rewards resume next epoch.',
    });
  }

  return traces;
}

/**
 * Spec: `process_inactivity_updates(state)`
 */
export function processInactivityUpdates(state: BeaconState): void {
  for (let i = 0; i < state.validators.length; i++) {
    const v = state.validators[i];
    if (!isActiveValidator(v, state.epoch)) continue;

    const participatedTarget =
      !v.slashed && (state.currentEpochParticipation[i] & TIMELY_TARGET_FLAG) !== 0;

    if (state.inInactivityLeak) {
      if (participatedTarget) {
        v.inactivityScore = v.inactivityScore > 0n ? v.inactivityScore - 1n : 0n;
      } else {
        v.inactivityScore += INACTIVITY_SCORE_BIAS;
      }
    } else if (v.inactivityScore > 0n) {
      v.inactivityScore =
        v.inactivityScore > INACTIVITY_SCORE_RECOVERY_RATE
          ? v.inactivityScore - INACTIVITY_SCORE_RECOVERY_RATE
          : 0n;
    }
  }
}

/**
 * Spec: `process_rewards_and_penalties(state)`
 * Applies exact source/target/head flag deltas AND quadratic inactivity leak penalties.
 */
export function processRewardsAndPenalties(state: BeaconState): SpecTraceEntry[] {
  const traces: SpecTraceEntry[] = [];
  const currentEpoch = state.epoch;
  const totalActiveBalance = getTotalActiveBalance(state.validators, currentEpoch);
  const totalActiveIncrements = totalActiveBalance / EFFECTIVE_BALANCE_INCREMENT;
  const baseRewardPerIncrement = getBaseRewardPerIncrement(totalActiveBalance);

  // Sum participating increments for each flag across unslashed active validators
  let sourceInc = 0n;
  let targetInc = 0n;
  let headInc = 0n;

  for (let i = 0; i < state.validators.length; i++) {
    const v = state.validators[i];
    if (v.slashed || !isActiveValidator(v, currentEpoch)) continue;
    const inc = v.effectiveBalance / EFFECTIVE_BALANCE_INCREMENT;
    const mask = state.currentEpochParticipation[i] ?? 0;
    if ((mask & TIMELY_SOURCE_FLAG) !== 0) sourceInc += inc;
    if ((mask & TIMELY_TARGET_FLAG) !== 0) targetInc += inc;
    if ((mask & TIMELY_HEAD_FLAG) !== 0) headInc += inc;
  }

  for (let i = 0; i < state.validators.length; i++) {
    const v = state.validators[i];
    if (!isActiveValidator(v, currentEpoch)) continue;

    const baseReward = getBaseReward(v.effectiveBalance, totalActiveBalance);
    const mask = v.slashed ? 0 : state.currentEpochParticipation[i] ?? 0;

    const sourceAttested = (mask & TIMELY_SOURCE_FLAG) !== 0;
    const targetAttested = (mask & TIMELY_TARGET_FLAG) !== 0;
    const headAttested = (mask & TIMELY_HEAD_FLAG) !== 0;

    const sourceDelta = computeFlagDelta({
      baseReward,
      weight: TIMELY_SOURCE_WEIGHT,
      attested: sourceAttested,
      inInactivityLeak: state.inInactivityLeak,
      isHeadFlag: false,
      unslashedParticipatingIncrements: sourceInc,
      totalActiveIncrements,
    });

    const targetDelta = computeFlagDelta({
      baseReward,
      weight: TIMELY_TARGET_WEIGHT,
      attested: targetAttested,
      inInactivityLeak: state.inInactivityLeak,
      isHeadFlag: false,
      unslashedParticipatingIncrements: targetInc,
      totalActiveIncrements,
    });

    const headDelta = computeFlagDelta({
      baseReward,
      weight: TIMELY_HEAD_WEIGHT,
      attested: headAttested,
      inInactivityLeak: state.inInactivityLeak,
      isHeadFlag: true,
      unslashedParticipatingIncrements: headInc,
      totalActiveIncrements,
    });

    // Quadratic inactivity leak penalty for non-participating validators
    let leakPenalty = 0n;
    if (!targetAttested && v.inactivityScore > 0n) {
      leakPenalty = computeInactivityLeakPenalty(
        v.effectiveBalance,
        v.inactivityScore,
        INACTIVITY_PENALTY_QUOTIENT_MINIMAL_SIM
      );
    }

    const netAttestationDelta = sourceDelta + targetDelta + headDelta;
    if (netAttestationDelta >= 0n) {
      increaseBalance(v, netAttestationDelta);
    } else {
      decreaseBalance(v, -netAttestationDelta);
    }

    if (leakPenalty > 0n) {
      decreaseBalance(v, leakPenalty);
    }

    const totalDelta = netAttestationDelta - leakPenalty;

    if (v.isPlayer) {
      traces.push({
        id: `rewards-e${currentEpoch}-v${v.index}`,
        slot: state.slot,
        epoch: currentEpoch,
        specFunction: 'get_flag_index_deltas',
        category: totalDelta >= 0n ? 'REWARD' : 'PENALTY',
        deltaGwei: netAttestationDelta,
        formulaText: `base_per_inc = (1e9 * 64) / isqrt(${totalActiveBalance.toString()}) = ${baseRewardPerIncrement.toString()} Gwei | base_reward(${formatGweiToEth(v.effectiveBalance, 0)} ETH) = ${baseReward.toString()} Gwei | src(14/64)=${formatSignedGweiToEth(sourceDelta)} | tgt(26/64)=${formatSignedGweiToEth(targetDelta)} | head(14/64)=${formatSignedGweiToEth(headDelta)}`,
        beginnerSummary: state.inInactivityLeak && targetAttested
          ? `Inactivity Leak is active: your online validator earned 0.000000 ETH this epoch (staying safely flat while offline peers bleed stake to heal finality).`
          : sourceAttested && targetAttested && headAttested
          ? `Perfect Epoch ${currentEpoch} attestation! You nailed Source (14/64), Target (26/64), and Head (14/64) for ${formatSignedGweiToEth(netAttestationDelta)}.`
          : !sourceAttested && !targetAttested
          ? `Missed Epoch ${currentEpoch} attestation: penalized for missing Source and Target (${formatSignedGweiToEth(netAttestationDelta)}). Note that missing Head carries 0 penalty—only missed reward.`
          : `Partial Epoch ${currentEpoch} attestation (${sourceAttested ? 'SRC:OK' : 'SRC:MISS'} ${targetAttested ? 'TGT:OK' : 'TGT:MISS'} ${headAttested ? 'HEAD:OK' : 'HEAD:MISS'}) -> ${formatSignedGweiToEth(netAttestationDelta)}.`,
        mainnetNote: `1 Minimal Epoch (8 slots) <-> 1 Mainnet Epoch (32 slots / 6.4 min). Base reward scales inversely with sqrt(total staked ETH).`,
      });

      if (leakPenalty > 0n) {
        traces.push({
          id: `leak-pen-e${currentEpoch}-v${v.index}`,
          slot: state.slot,
          epoch: currentEpoch,
          specFunction: 'get_inactivity_penalty_deltas',
          category: 'PENALTY',
          deltaGwei: -leakPenalty,
          formulaText: `leak_penalty = (EB=${formatGweiToEth(v.effectiveBalance, 0)} ETH * score=${v.inactivityScore.toString()}) / (${INACTIVITY_SCORE_BIAS.toString()} * ${INACTIVITY_PENALTY_QUOTIENT_MINIMAL_SIM.toString()}) = -${formatGweiToEth(leakPenalty, 6)} ETH [Sim scaled ${INACTIVITY_PENALTY_SCALE_FACTOR.toString()}x from Mainnet quotient ${INACTIVITY_PENALTY_QUOTIENT_BELLATRIX.toString()}]`,
          beginnerSummary: `Your validator was offline during an Inactivity Leak! Because your inactivity score climbed to ${v.inactivityScore.toString()}, you lost -${formatGweiToEth(leakPenalty, 6)} ETH this epoch—and the drain accelerates quadratically every epoch you stay offline.`,
          mainnetNote: `Mainnet uses INACTIVITY_PENALTY_QUOTIENT_BELLATRIX = 16,777,216 (taking ~18 days to drain 50%); minimal sim scales this so quadratic finality recovery plays out in ~9 epochs.`,
        });
      }
    }
  }

  return traces;
}

/**
 * Spec: `process_effective_balance_updates(state)`
 * Applies the -0.25 ETH downward / +1.25 ETH upward hysteresis thresholds.
 */
export function processEffectiveBalanceUpdates(state: BeaconState): SpecTraceEntry[] {
  const traces: SpecTraceEntry[] = [];

  for (const v of state.validators) {
    const prevEb = v.effectiveBalance;
    const res = computeUpdatedEffectiveBalance(
      v.balance,
      v.effectiveBalance,
      v.withdrawalCredentials
    );
    if (res.changed) {
      v.effectiveBalance = res.nextEffectiveBalance;
      if (v.isPlayer) {
        traces.push({
          id: `hysteresis-e${state.epoch}-v${v.index}`,
          slot: state.slot,
          epoch: state.epoch,
          specFunction: 'process_effective_balance_updates',
          category: 'HYSTERESIS',
          deltaGwei: res.nextEffectiveBalance - prevEb,
          formulaText:
            res.direction === 'DOWN'
              ? `balance(${formatGweiToEth(v.balance, 4)}) + 0.25 ETH < EB(${formatGweiToEth(prevEb, 0)}) -> EB lowered to ${formatGweiToEth(res.nextEffectiveBalance, 0)} ETH`
              : `EB(${formatGweiToEth(prevEb, 0)}) + 1.25 ETH < balance(${formatGweiToEth(v.balance, 4)}) -> EB raised to ${formatGweiToEth(res.nextEffectiveBalance, 0)} ETH (${v.withdrawalCredentials})`,
          beginnerSummary:
            res.direction === 'DOWN'
              ? `Effective Balance Hysteresis triggered! Because your balance fell below ${(Number(prevEb / EFFECTIVE_BALANCE_INCREMENT) - 0.25).toFixed(2)} ETH, your Effective Balance dropped from ${formatGweiToEth(prevEb, 0)} ETH to ${formatGweiToEth(res.nextEffectiveBalance, 0)} ETH—you'll now need ${(Number(res.nextEffectiveBalance / EFFECTIVE_BALANCE_INCREMENT) + 1.25).toFixed(2)} ETH to climb back up!`
              : `Effective Balance stepped UP from ${formatGweiToEth(prevEb, 0)} ETH to ${formatGweiToEth(res.nextEffectiveBalance, 0)} ETH after crossing the +1.25 ETH hysteresis buffer! Your rewards and proposal odds just increased.`,
        });
      }
    }

    // Ejection rule: if active & effective balance <= 16 ETH, force exit
    if (isActiveValidator(v, state.epoch) && v.effectiveBalance <= EJECTION_BALANCE) {
      v.exitEpoch = state.epoch + 1;
      v.withdrawableEpoch = v.exitEpoch + MIN_VALIDATOR_WITHDRAWABILITY_DELAY;
    }
  }

  return traces;
}

/**
 * Spec: `process_slashings(state)`
 * Deducts proportional correlation penalty when a slashed validator reaches the midpoint
 * of their withdrawability window.
 */
export function processSlashings(state: BeaconState): SpecTraceEntry[] {
  const traces: SpecTraceEntry[] = [];
  const epoch = state.epoch;
  const totalActiveBalance = getTotalActiveBalance(state.validators, epoch);
  const sumSlashings = state.slashings.reduce((acc, s) => acc + s, 0n);

  for (const v of state.validators) {
    if (!v.slashed) continue;
    const midpoint =
      v.withdrawableEpoch - Math.floor(MIN_VALIDATOR_WITHDRAWABILITY_DELAY / 2);
    if (epoch === midpoint) {
      const corr = computeCorrelatedSlashingPenalty(
        v.effectiveBalance,
        sumSlashings,
        totalActiveBalance
      );
      const lost = decreaseBalance(v, corr.correlationPenalty);
      if (v.slashingEvent) {
        v.slashingEvent.correlationPenaltyGwei = lost;
        v.slashingEvent.finalBalanceGwei = v.balance;
      }

      if (v.isPlayer) {
        traces.push({
          id: `slash-corr-e${epoch}-v${v.index}`,
          slot: state.slot,
          epoch,
          specFunction: 'process_slashings (Correlation Penalty)',
          category: 'SLASHING',
          deltaGwei: -lost,
          formulaText: `corr_penalty = EB(${formatGweiToEth(v.effectiveBalance, 0)} ETH) * min(${PROPORTIONAL_SLASHING_MULTIPLIER_BELLATRIX.toString()} * slashed_window(${formatGweiToEth(sumSlashings, 0)} ETH), active(${formatGweiToEth(totalActiveBalance, 0)} ETH)) / active = -${formatGweiToEth(lost, 6)} ETH`,
          beginnerSummary: `Correlated slashing penalty settled at the exit-window midpoint! Because ${corr.effectiveSlashedRatioPct.toFixed(1)}% of active stake was slashed in the same window, the 3x multiplier burned -${formatGweiToEth(lost, 4)} ETH.`,
        });
      }
    }
  }

  return traces;
}

/**
 * Capella/Electra automatic withdrawal sweep for 0x01 validators (balance > 32 ETH).
 * 0x02 validators retain balance in BeaconState so rewards compound up to 2,048 ETH!
 */
export function processAutoWithdrawals(state: BeaconState): SpecTraceEntry[] {
  const traces: SpecTraceEntry[] = [];

  for (const v of state.validators) {
    if (
      v.withdrawalCredentials === '0x01' &&
      !v.slashed &&
      isActiveValidator(v, state.epoch) &&
      v.balance > MAX_EFFECTIVE_BALANCE_0X01
    ) {
      const excess = v.balance - MAX_EFFECTIVE_BALANCE_0X01;
      v.balance = MAX_EFFECTIVE_BALANCE_0X01;
      if (v.isPlayer) {
        state.playerWalletGwei += excess;
        traces.push({
          id: `sweep-0x01-e${state.epoch}-v${v.index}`,
          slot: state.slot,
          epoch: state.epoch,
          specFunction: 'process_withdrawals (0x01 Auto-Sweep)',
          category: 'PECTRA',
          deltaGwei: 0n,
          formulaText: `0x01 cap = 32.000000 ETH -> swept excess +${formatGweiToEth(excess, 6)} ETH to Execution Wallet`,
          beginnerSummary: `Because ${v.label} uses legacy 0x01 credentials, excess rewards above 32 ETH (${formatGweiToEth(excess, 6)} ETH) were auto-swept to your wallet instead of compounding. Upgrade to 0x02 (Pectra) to compound up to 2,048 ETH!`,
        });
      }
    }
  }

  return traces;
}

/**
 * Full Epoch Transition (`process_epoch`) executed at epoch boundary.
 */
export function processEpoch(
  state: BeaconState,
  seed: number,
  forcedNextProposers?: Map<number, number>,
  forcePlayerSyncCommittee?: boolean
): { traces: SpecTraceEntry[]; nextSeed: number } {
  const traces: SpecTraceEntry[] = [];

  // 1. Justification & Finalization (Casper FFG)
  traces.push(...processJustificationAndFinalization(state));

  // 2. Update inactivity scores
  processInactivityUpdates(state);

  // 3. Apply attestation flag rewards/penalties & quadratic leak penalties
  traces.push(...processRewardsAndPenalties(state));

  // 4. Process correlated slashings at midpoint
  traces.push(...processSlashings(state));

  // 5. Update effective balances with hysteresis & check ejection
  traces.push(...processEffectiveBalanceUpdates(state));

  // 6. Auto-sweep 0x01 excess balances
  traces.push(...processAutoWithdrawals(state));

  // 7. Rotate participation flags & prepare next epoch
  state.previousEpochParticipation = [...state.currentEpochParticipation];
  state.currentEpochParticipation = new Array(state.validators.length).fill(0);

  const nextEpoch = state.epoch + 1;
  state.slashings[nextEpoch % EPOCHS_PER_SLASHINGS_VECTOR] = 0n;

  const propRes = buildProposerSchedule(
    state.validators,
    nextEpoch,
    SLOTS_PER_EPOCH,
    seed,
    forcedNextProposers
  );
  state.proposerSchedule = propRes.schedule;
  let nextSeed = propRes.nextSeed;

  if (nextEpoch % EPOCHS_PER_SYNC_COMMITTEE_PERIOD === 0 || forcePlayerSyncCommittee) {
    const syncRes = selectSyncCommittee(
      state.validators,
      nextEpoch,
      SYNC_COMMITTEE_SIZE,
      nextSeed,
      forcePlayerSyncCommittee ? 0 : undefined
    );
    state.syncCommitteeIndices = syncRes.indices;
    nextSeed = syncRes.nextSeed;
  }

  return { traces, nextSeed };
}

/**
 * Advance `state.slot` to `targetSlot`, running `processEpoch` across each epoch boundary.
 */
export function processSlots(
  state: BeaconState,
  targetSlot: number,
  seed: number,
  forcedNextProposers?: Map<number, number>,
  forcePlayerSyncCommittee?: boolean
): { traces: SpecTraceEntry[]; nextSeed: number; epochTransitioned: boolean } {
  if (targetSlot < state.slot) {
    throw new Error(`Cannot rewind slot from ${state.slot} to ${targetSlot}`);
  }
  const traces: SpecTraceEntry[] = [];
  let nextSeed = seed;
  let epochTransitioned = false;

  while (state.slot < targetSlot) {
    if ((state.slot + 1) % SLOTS_PER_EPOCH === 0) {
      const epochRes = processEpoch(
        state,
        nextSeed,
        forcedNextProposers,
        forcePlayerSyncCommittee
      );
      traces.push(...epochRes.traces);
      nextSeed = epochRes.nextSeed;
      epochTransitioned = true;
    }
    state.slot += 1;
    state.epoch = computeEpochAtSlot(state.slot);
  }

  return { traces, nextSeed, epochTransitioned };
}

/**
 * Spec (Pectra / Electra): `slash_validator`
 * Immediately deducts 1/4096 initial penalty, pays whistleblower & proposer rewards,
 * queues forced exit, records in `state.slashings`, and calculates exact projected
 * correlation penalty (supporting Sandbox correlated-slashing slider injection).
 */
export function slashValidator(params: {
  state: BeaconState;
  slashedIndex: number;
  offense: SlashingOffense;
  proposerIndex: number;
  whistleblowerIndex?: number;
  /** Optional override for Sandbox: simulate X% of total active network slashed in same window */
  simulatedCorrelatedPct?: number;
  /** Immediately apply correlated penalty too (for Fast-Forward Exit Queue) */
  applyCorrelationImmediately?: boolean;
}): { record: SlashingRecord; traces: SpecTraceEntry[] } {
  const {
    state,
    slashedIndex,
    offense,
    proposerIndex,
    whistleblowerIndex = proposerIndex,
    simulatedCorrelatedPct,
    applyCorrelationImmediately = false,
  } = params;

  const target = state.validators[slashedIndex];
  if (!target || !isSlashableValidator(target, state.epoch)) {
    throw new Error(`Validator ${slashedIndex} is not slashable at epoch ${state.epoch}`);
  }

  const totalActiveBalance = getTotalActiveBalance(state.validators, state.epoch);
  const epoch = state.epoch;

  // 1. Mark slashed & schedule forced exit
  target.slashed = true;
  target.online = false;
  target.exitEpoch = epoch + 1;
  target.withdrawableEpoch = target.exitEpoch + MIN_VALIDATOR_WITHDRAWABILITY_DELAY;

  // 2. Record effective balance in slashings ring buffer
  let windowSlashedBalance = target.effectiveBalance;
  if (simulatedCorrelatedPct !== undefined && simulatedCorrelatedPct > 0) {
    // Convert slider percentage (1%..35%) to exact Gwei of totalActiveBalance
    const scaled =
      (totalActiveBalance * BigInt(Math.round(simulatedCorrelatedPct * 100))) / 10_000n;
    windowSlashedBalance = scaled > target.effectiveBalance ? scaled : target.effectiveBalance;
  }

  state.slashings[epoch % EPOCHS_PER_SLASHINGS_VECTOR] += windowSlashedBalance;
  const totalSlashedInWindow = state.slashings.reduce((acc, x) => acc + x, 0n);

  // 3. Initial Electra slashing penalty (1/4096) & whistleblower/proposer rewards
  const {
    initialPenalty,
    whistleblowerReward,
    proposerReward,
    whistleblowerNetReward,
  } = computeInitialSlashingPenalty(target.effectiveBalance);

  const actualInitialPenalty = decreaseBalance(target, initialPenalty);

  const proposer = state.validators[proposerIndex];
  const whistleblower = state.validators[whistleblowerIndex];
  if (proposer && whistleblower && proposerIndex === whistleblowerIndex) {
    increaseBalance(proposer, whistleblowerReward);
  } else {
    if (proposer) increaseBalance(proposer, proposerReward);
    if (whistleblower) increaseBalance(whistleblower, whistleblowerNetReward);
  }

  // 4. Compute correlated penalty
  const corr = computeCorrelatedSlashingPenalty(
    target.effectiveBalance,
    totalSlashedInWindow,
    totalActiveBalance
  );

  let appliedCorrelationPenalty = corr.correlationPenalty;
  if (applyCorrelationImmediately) {
    appliedCorrelationPenalty = decreaseBalance(target, corr.correlationPenalty);
  }

  const projectedFinalBalance =
    applyCorrelationImmediately
      ? target.balance
      : target.balance > corr.correlationPenalty
      ? target.balance - corr.correlationPenalty
      : 0n;

  const record: SlashingRecord = {
    offense,
    slot: state.slot,
    epoch,
    slashedValidatorIndex: slashedIndex,
    whistleblowerIndex,
    proposerIndex,
    initialPenaltyGwei: actualInitialPenalty,
    whistleblowerRewardGwei: whistleblowerReward,
    proposerRewardGwei: proposerReward,
    correlationPenaltyGwei: appliedCorrelationPenalty,
    correlatedSlashedRatioPct: corr.effectiveSlashedRatioPct,
    exitEpoch: target.exitEpoch,
    withdrawableEpoch: target.withdrawableEpoch,
    finalBalanceGwei: projectedFinalBalance,
  };

  target.slashingEvent = record;
  if (target.isPlayer) {
    state.healthMetrics.slashingEvents += 1;
  }

  const offenseLabel =
    offense === 'DOUBLE_PROPOSAL'
      ? 'Double Block Proposal (same slot)'
      : offense === 'DOUBLE_VOTE'
      ? 'Double Attestation Vote (two targets in same epoch)'
      : 'Casper FFG Surround Vote (nested source->target spans)';

  const traces: SpecTraceEntry[] = [
    {
      id: `slash-init-${state.slot}-${slashedIndex}`,
      slot: state.slot,
      epoch,
      specFunction: 'slash_validator (Electra 1/4096)',
      category: 'SLASHING',
      deltaGwei: -actualInitialPenalty,
      formulaText: `initial_penalty = EB(${formatGweiToEth(target.effectiveBalance, 0)} ETH) / ${MIN_SLASHING_PENALTY_QUOTIENT_ELECTRA.toString()} = -${formatGweiToEth(actualInitialPenalty, 6)} ETH | whistleblower_reward = +${formatGweiToEth(whistleblowerReward, 6)} ETH`,
      beginnerSummary: `SLASHED for ${offenseLabel}! Under Pectra (EIP-7251), the immediate penalty is only 1/4096 (-${formatGweiToEth(actualInitialPenalty, 5)} ETH) instead of 1 ETH—but your validator is forcibly ejected and faces the correlated penalty next.`,
      mainnetNote:
        'Pectra lowered the initial slashing penalty from 1/32 to 1/4096 to protect large compounding validators from minor isolated operational mistakes, while keeping the brutal 3x correlation penalty intact.',
    },
    {
      id: `slash-corr-proj-${state.slot}-${slashedIndex}`,
      slot: state.slot,
      epoch,
      specFunction: 'process_slashings (3x Correlation Penalty)',
      category: 'SLASHING',
      deltaGwei: -appliedCorrelationPenalty,
      formulaText: `corr_penalty = EB * min(3 * ${corr.effectiveSlashedRatioPct.toFixed(1)}%, 100%) = -${formatGweiToEth(appliedCorrelationPenalty, 6)} ETH (Final withdrawable: ${formatGweiToEth(projectedFinalBalance, 4)} ETH at Epoch ${target.withdrawableEpoch})`,
      beginnerSummary:
        corr.effectiveSlashedRatioPct >= 33.3
          ? `CATASTROPHIC CORRELATED SLASHING! Because ${corr.effectiveSlashedRatioPct.toFixed(1)}% (>= 1/3) of network stake slashed together, the 3x multiplier wipes out 100% of your Effective Balance!`
          : `With ${corr.effectiveSlashedRatioPct.toFixed(1)}% of network stake slashed in the same window, the 3x proportional penalty burns -${formatGweiToEth(appliedCorrelationPenalty, 4)} ETH before exit.`,
    },
  ];

  return { record, traces };
}

/**
 * Pectra (EIP-7251): Upgrade validator withdrawal credentials from 0x01 to 0x02 (compounding up to 2,048 ETH).
 */
export function upgradeCredentialsTo0x02(
  state: BeaconState,
  validatorIndex: number
): SpecTraceEntry {
  const v = state.validators[validatorIndex];
  if (!v) throw new Error(`Validator ${validatorIndex} not found`);
  v.withdrawalCredentials = '0x02';

  return {
    id: `pectra-0x02-${state.slot}-${validatorIndex}`,
    slot: state.slot,
    epoch: state.epoch,
    specFunction: 'switch_to_compounding_validator (EIP-7251)',
    category: 'PECTRA',
    deltaGwei: 0n,
    formulaText: `withdrawal_credentials: 0x01 (cap 32 ETH) -> 0x02 (MAX_EFFECTIVE_BALANCE_ELECTRA = 2,048 ETH)`,
    beginnerSummary: `${v.label} upgraded to Pectra 0x02 credentials! Rewards and deposits now stay staked and compound up to 2,048 ETH instead of auto-sweeping at 32 ETH.`,
  };
}

/**
 * Pectra (EIP-7251): Consolidate source validator into target 0x02 compounding validator.
 */
export function consolidateValidators(
  state: BeaconState,
  sourceIndex: number,
  targetIndex: number
): SpecTraceEntry {
  const source = state.validators[sourceIndex];
  const target = state.validators[targetIndex];
  if (!source || !target) throw new Error('Invalid validator indices for consolidation');
  if (sourceIndex === targetIndex) throw new Error('Cannot consolidate validator into itself');
  if (target.withdrawalCredentials !== '0x02') {
    throw new Error('Target validator must have 0x02 compounding credentials first');
  }
  if (source.slashed || target.slashed) {
    throw new Error('Slashed validators cannot be consolidated');
  }

  const transferred = source.balance;
  source.balance = 0n;
  source.effectiveBalance = 0n;
  source.exitEpoch = state.epoch;
  source.withdrawableEpoch = state.epoch;
  source.online = false;

  target.balance += transferred;
  const ebRes = computeUpdatedEffectiveBalance(
    target.balance,
    target.effectiveBalance,
    '0x02'
  );
  target.effectiveBalance = ebRes.nextEffectiveBalance;

  return {
    id: `pectra-consolidate-${state.slot}-${sourceIndex}-${targetIndex}`,
    slot: state.slot,
    epoch: state.epoch,
    specFunction: 'process_pending_consolidations (EIP-7251)',
    category: 'PECTRA',
    deltaGwei: 0n,
    formulaText: `merged ${formatGweiToEth(transferred, 4)} ETH from ${source.label} -> ${target.label} | new_EB = ${formatGweiToEth(target.effectiveBalance, 0)} ETH`,
    beginnerSummary: `Consolidated ${source.label} into ${target.label}! Your combined ${formatGweiToEth(target.effectiveBalance, 0)} ETH Effective Balance earns higher rewards, wins block proposals more often, and reduces network gossip—while increasing PeerDAS custody columns.`,
  };
}

/**
 * Deposit ETH from the player's local execution wallet into a validator.
 */
export function topUpValidatorDeposit(
  state: BeaconState,
  validatorIndex: number,
  amountGwei: bigint
): SpecTraceEntry {
  const v = state.validators[validatorIndex];
  if (!v) throw new Error(`Validator ${validatorIndex} not found`);
  if (amountGwei <= 0n || amountGwei > state.playerWalletGwei) {
    throw new Error('Insufficient wallet reserve for deposit top-up');
  }

  state.playerWalletGwei -= amountGwei;
  v.balance += amountGwei;
  const ebRes = computeUpdatedEffectiveBalance(
    v.balance,
    v.effectiveBalance,
    v.withdrawalCredentials
  );
  v.effectiveBalance = ebRes.nextEffectiveBalance;

  return {
    id: `pectra-deposit-${state.slot}-${validatorIndex}`,
    slot: state.slot,
    epoch: state.epoch,
    specFunction: 'process_deposit (EIP-6110)',
    category: 'PECTRA',
    deltaGwei: amountGwei,
    formulaText: `balance += ${formatGweiToEth(amountGwei, 4)} ETH -> balance=${formatGweiToEth(v.balance, 4)} ETH, EB=${formatGweiToEth(v.effectiveBalance, 0)} ETH`,
    beginnerSummary: `Deposited +${formatGweiToEth(amountGwei, 4)} ETH from your wallet into ${v.label}. ${
      v.withdrawalCredentials === '0x02'
        ? `Effective Balance is now ${formatGweiToEth(v.effectiveBalance, 0)} ETH.`
        : 'Note: on 0x01 credentials, anything above 32 ETH will auto-sweep back at epoch end!'
    }`,
  };
}

/**
 * Pectra (EIP-7002): Execution-layer triggered partial withdrawal (retaining >= 32 ETH minimum).
 */
export function triggerPartialWithdrawal(
  state: BeaconState,
  validatorIndex: number,
  amountGwei: bigint
): SpecTraceEntry {
  const v = state.validators[validatorIndex];
  if (!v) throw new Error(`Validator ${validatorIndex} not found`);
  const maxWithdrawable =
    v.balance > MIN_ACTIVATION_BALANCE ? v.balance - MIN_ACTIVATION_BALANCE : 0n;
  const actual = amountGwei > maxWithdrawable ? maxWithdrawable : amountGwei;
  if (actual <= 0n) {
    throw new Error('No withdrawable balance above the 32 ETH minimum activation floor');
  }

  v.balance -= actual;
  state.playerWalletGwei += actual;
  const ebRes = computeUpdatedEffectiveBalance(
    v.balance,
    v.effectiveBalance,
    v.withdrawalCredentials
  );
  v.effectiveBalance = ebRes.nextEffectiveBalance;

  return {
    id: `pectra-partial-wd-${state.slot}-${validatorIndex}`,
    slot: state.slot,
    epoch: state.epoch,
    specFunction: 'process_withdrawal_request (EIP-7002 Partial)',
    category: 'PECTRA',
    deltaGwei: -actual,
    formulaText: `withdrew ${formatGweiToEth(actual, 4)} ETH -> wallet | remaining balance=${formatGweiToEth(v.balance, 4)} ETH, EB=${formatGweiToEth(v.effectiveBalance, 0)} ETH`,
    beginnerSummary: `Executed an EIP-7002 execution-layer partial withdrawal of ${formatGweiToEth(actual, 4)} ETH straight to your wallet while keeping ${v.label} active above 32 ETH.`,
  };
}

/**
 * Pectra (EIP-7002): Voluntary exit triggered by execution layer / operator.
 */
export function triggerVoluntaryExit(
  state: BeaconState,
  validatorIndex: number
): SpecTraceEntry {
  const v = state.validators[validatorIndex];
  if (!v) throw new Error(`Validator ${validatorIndex} not found`);
  if (v.exitEpoch !== FAR_FUTURE_EPOCH) {
    throw new Error(`Validator ${validatorIndex} is already exiting or exited`);
  }

  v.exitEpoch = state.epoch + 2;
  v.withdrawableEpoch = v.exitEpoch + MIN_VALIDATOR_WITHDRAWABILITY_DELAY;

  return {
    id: `pectra-exit-${state.slot}-${validatorIndex}`,
    slot: state.slot,
    epoch: state.epoch,
    specFunction: 'initiate_validator_exit (EIP-7002)',
    category: 'PECTRA',
    deltaGwei: 0n,
    formulaText: `exit_epoch = ${v.exitEpoch}, withdrawable_epoch = ${v.withdrawableEpoch}`,
    beginnerSummary: `Voluntary exit initiated for ${v.label}. You must keep signing duties until Epoch ${v.exitEpoch}; full stake becomes withdrawable at Epoch ${v.withdrawableEpoch}.`,
  };
}
