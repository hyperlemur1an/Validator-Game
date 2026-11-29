/**
 * Pure BigInt Ethereum Consensus Spec Math Helpers
 * Zero floating-point balance arithmetic — 100% deterministic bigint Gwei precision.
 */

import {
  BASE_REWARD_FACTOR,
  EFFECTIVE_BALANCE_INCREMENT,
  GWEI_PER_ETH,
  HYSTERESIS_DOWNWARD_THRESHOLD,
  HYSTERESIS_UPWARD_THRESHOLD,
  INACTIVITY_PENALTY_QUOTIENT_MINIMAL_SIM,
  INACTIVITY_SCORE_BIAS,
  MAX_EFFECTIVE_BALANCE_0X01,
  MAX_EFFECTIVE_BALANCE_ELECTRA,
  MIN_SLASHING_PENALTY_QUOTIENT_ELECTRA,
  PROPORTIONAL_SLASHING_MULTIPLIER_BELLATRIX,
  PROPOSER_REWARD_DENOMINATOR,
  PROPOSER_WEIGHT,
  SLOTS_PER_EPOCH,
  SYNC_COMMITTEE_SIZE,
  SYNC_REWARD_WEIGHT,
  WEIGHT_DENOMINATOR,
  WHISTLEBLOWER_REWARD_QUOTIENT_ELECTRA,
} from './constants';
import type { Validator, WithdrawalCredentialsType } from './types';

/**
 * Exact integer square root (Newton's method) matching `integer_squareroot` in consensus-specs.
 */
export function integerSquareRoot(n: bigint): bigint {
  if (n < 0n) {
    throw new RangeError('integerSquareRoot input must be non-negative');
  }
  if (n < 2n) return n;

  let x = n;
  let y = (x + 1n) / 2n;
  while (y < x) {
    x = y;
    y = (x + n / x) / 2n;
  }
  return x;
}

/**
 * Spec: `get_base_reward_per_increment(state)`
 * base_reward_per_increment = (EFFECTIVE_BALANCE_INCREMENT * BASE_REWARD_FACTOR) // integer_squareroot(total_active_balance)
 */
export function getBaseRewardPerIncrement(totalActiveBalance: bigint): bigint {
  const safeTotal =
    totalActiveBalance > EFFECTIVE_BALANCE_INCREMENT
      ? totalActiveBalance
      : EFFECTIVE_BALANCE_INCREMENT;
  return (EFFECTIVE_BALANCE_INCREMENT * BASE_REWARD_FACTOR) / integerSquareRoot(safeTotal);
}

/**
 * Spec: `get_base_reward(state, index)`
 * increments = validator.effective_balance // EFFECTIVE_BALANCE_INCREMENT
 * return increments * get_base_reward_per_increment(state)
 */
export function getBaseReward(
  effectiveBalance: bigint,
  totalActiveBalance: bigint
): bigint {
  const increments = effectiveBalance / EFFECTIVE_BALANCE_INCREMENT;
  return increments * getBaseRewardPerIncrement(totalActiveBalance);
}

/**
 * Compute reward/penalty for a single participation flag (source=14, target=26, head=14).
 * Spec: `get_flag_index_deltas`
 */
export function computeFlagDelta(params: {
  baseReward: bigint;
  weight: bigint;
  attested: boolean;
  inInactivityLeak: boolean;
  isHeadFlag: boolean;
  unslashedParticipatingIncrements: bigint;
  totalActiveIncrements: bigint;
}): bigint {
  const {
    baseReward,
    weight,
    attested,
    inInactivityLeak,
    isHeadFlag,
    unslashedParticipatingIncrements,
    totalActiveIncrements,
  } = params;

  const safeActiveInc = totalActiveIncrements > 0n ? totalActiveIncrements : 1n;

  if (attested) {
    if (inInactivityLeak) {
      // During an inactivity leak, online validators receive 0 attestation rewards (stay flat)
      return 0n;
    }
    const rewardNumerator = baseReward * weight * unslashedParticipatingIncrements;
    return rewardNumerator / (safeActiveInc * WEIGHT_DENOMINATOR);
  }

  // Missing the head flag incurs 0 penalty (only missed opportunity)
  if (isHeadFlag) {
    return 0n;
  }

  // Missing source or target incurs a real penalty
  return -((baseReward * weight) / WEIGHT_DENOMINATOR);
}

/**
 * Spec: `process_effective_balance_updates` (with Electra 0x01 / 0x02 cap)
 * Downward threshold: 0.25 ETH (`balance + 0.25 ETH < effective_balance`)
 * Upward threshold: 1.25 ETH (`effective_balance + 1.25 ETH < balance`)
 */
export function computeUpdatedEffectiveBalance(
  balance: bigint,
  currentEffectiveBalance: bigint,
  credentials: WithdrawalCredentialsType
): {
  nextEffectiveBalance: bigint;
  changed: boolean;
  direction: 'UP' | 'DOWN' | 'UNCHANGED';
} {
  const maxEffective =
    credentials === '0x02' ? MAX_EFFECTIVE_BALANCE_ELECTRA : MAX_EFFECTIVE_BALANCE_0X01;

  if (
    balance + HYSTERESIS_DOWNWARD_THRESHOLD < currentEffectiveBalance ||
    currentEffectiveBalance + HYSTERESIS_UPWARD_THRESHOLD < balance
  ) {
    const floored = balance - (balance % EFFECTIVE_BALANCE_INCREMENT);
    const clamped = floored > maxEffective ? maxEffective : floored < 0n ? 0n : floored;
    if (clamped !== currentEffectiveBalance) {
      return {
        nextEffectiveBalance: clamped,
        changed: true,
        direction: clamped > currentEffectiveBalance ? 'UP' : 'DOWN',
      };
    }
  }

  return {
    nextEffectiveBalance: currentEffectiveBalance,
    changed: false,
    direction: 'UNCHANGED',
  };
}

/**
 * Spec: `get_inactivity_penalty_deltas`
 * penalty = (effective_balance * inactivity_score) // (INACTIVITY_SCORE_BIAS * INACTIVITY_PENALTY_QUOTIENT)
 */
export function computeInactivityLeakPenalty(
  effectiveBalance: bigint,
  inactivityScore: bigint,
  quotient: bigint = INACTIVITY_PENALTY_QUOTIENT_MINIMAL_SIM
): bigint {
  if (inactivityScore <= 0n || effectiveBalance <= 0n) return 0n;
  return (effectiveBalance * inactivityScore) / (INACTIVITY_SCORE_BIAS * quotient);
}

/**
 * Spec (Electra / Pectra): `slash_validator` initial penalty + whistleblower/proposer split
 */
export function computeInitialSlashingPenalty(effectiveBalance: bigint): {
  initialPenalty: bigint;
  whistleblowerReward: bigint;
  proposerReward: bigint;
  whistleblowerNetReward: bigint;
} {
  const initialPenalty = effectiveBalance / MIN_SLASHING_PENALTY_QUOTIENT_ELECTRA;
  const whistleblowerReward = effectiveBalance / WHISTLEBLOWER_REWARD_QUOTIENT_ELECTRA;
  const proposerReward = (whistleblowerReward * PROPOSER_WEIGHT) / WEIGHT_DENOMINATOR;
  const whistleblowerNetReward = whistleblowerReward - proposerReward;

  return {
    initialPenalty,
    whistleblowerReward,
    proposerReward,
    whistleblowerNetReward,
  };
}

/**
 * Spec (Bellatrix / Electra): `process_slashings` proportional correlation penalty
 * adjusted_total = min(total_slashed_in_window * 3, total_active_balance)
 * penalty = (effective_balance // INCREMENT) * (adjusted_total // (total_active_balance // INCREMENT))
 */
export function computeCorrelatedSlashingPenalty(
  validatorEffectiveBalance: bigint,
  totalSlashedInWindow: bigint,
  totalActiveBalance: bigint
): {
  correlationPenalty: bigint;
  adjustedSlashedBalance: bigint;
  effectiveSlashedRatioPct: number;
} {
  const safeTotalActive =
    totalActiveBalance >= EFFECTIVE_BALANCE_INCREMENT
      ? totalActiveBalance
      : EFFECTIVE_BALANCE_INCREMENT;

  const multiplied = totalSlashedInWindow * PROPORTIONAL_SLASHING_MULTIPLIER_BELLATRIX;
  const adjustedSlashedBalance =
    multiplied > safeTotalActive ? safeTotalActive : multiplied;

  const totalActiveIncrements = safeTotalActive / EFFECTIVE_BALANCE_INCREMENT;
  const penaltyPerIncrement = adjustedSlashedBalance / totalActiveIncrements;
  const validatorIncrements = validatorEffectiveBalance / EFFECTIVE_BALANCE_INCREMENT;
  const correlationPenalty = penaltyPerIncrement * validatorIncrements;

  // Percentage for display only (non-balance UI metadata)
  const ratioBps = Number((totalSlashedInWindow * 10_000n) / safeTotalActive);
  return {
    correlationPenalty,
    adjustedSlashedBalance,
    effectiveSlashedRatioPct: ratioBps / 100,
  };
}

/**
 * Spec: Sync committee participant reward & proposer reward per slot
 */
export function computeSyncCommitteeSlotRewards(totalActiveBalance: bigint): {
  participantReward: bigint;
  proposerRewardPerParticipant: bigint;
} {
  const baseRewardPerIncrement = getBaseRewardPerIncrement(totalActiveBalance);
  const totalActiveIncrements = totalActiveBalance / EFFECTIVE_BALANCE_INCREMENT;
  const totalBaseRewards = baseRewardPerIncrement * totalActiveIncrements;
  const maxParticipantRewards =
    (totalBaseRewards * SYNC_REWARD_WEIGHT) /
    WEIGHT_DENOMINATOR /
    BigInt(SLOTS_PER_EPOCH);
  const participantReward = maxParticipantRewards / BigInt(SYNC_COMMITTEE_SIZE);
  const proposerRewardPerParticipant =
    (participantReward * PROPOSER_WEIGHT) / (WEIGHT_DENOMINATOR - PROPOSER_WEIGHT);

  return {
    participantReward,
    proposerRewardPerParticipant,
  };
}

/**
 * Spec: Proposer reward for including timely attestations in a block.
 * proposer_reward = sum(flag_weight * attester_base_reward) // 448
 */
export function computeProposerAttestationReward(proposerRewardNumerator: bigint): bigint {
  return proposerRewardNumerator / PROPOSER_REWARD_DENOMINATOR;
}

/**
 * Sum effective balances of active validators (minimum 1 ETH increment per spec).
 */
export function getTotalActiveBalance(validators: Validator[], epoch: number): bigint {
  let total = 0n;
  for (const v of validators) {
    if (isActiveValidator(v, epoch)) {
      total += v.effectiveBalance;
    }
  }
  return total > EFFECTIVE_BALANCE_INCREMENT ? total : EFFECTIVE_BALANCE_INCREMENT;
}

export function isActiveValidator(v: Validator, epoch: number): boolean {
  return v.activationEpoch <= epoch && epoch < v.exitEpoch;
}

export function isSlashableValidator(v: Validator, epoch: number): boolean {
  return !v.slashed && v.activationEpoch <= epoch && epoch < v.withdrawableEpoch;
}

/**
 * Compute epoch number for a given slot.
 */
export function computeEpochAtSlot(slot: number): number {
  return Math.floor(slot / SLOTS_PER_EPOCH);
}

/**
 * Format Gwei bigint to clean ETH string with fixed decimal precision (no floating-point precision loss).
 */
export function formatGweiToEth(gwei: bigint, decimals: number = 6): string {
  const negative = gwei < 0n;
  const abs = negative ? -gwei : gwei;
  const whole = abs / GWEI_PER_ETH;
  if (decimals <= 0) {
    return `${negative ? '-' : ''}${whole.toString()}`;
  }
  const remainder = abs % GWEI_PER_ETH;
  const fracStr = remainder.toString().padStart(9, '0').slice(0, decimals);
  return `${negative ? '-' : ''}${whole.toString()}.${fracStr}`;
}

export function formatSignedGweiToEth(gwei: bigint, decimals: number = 6): string {
  if (gwei > 0n) return `+${formatGweiToEth(gwei, decimals)} ETH`;
  if (gwei < 0n) return `${formatGweiToEth(gwei, decimals)} ETH`;
  return decimals <= 0 ? '0 ETH' : `0.${'0'.repeat(decimals)} ETH`;
}

/**
 * Deterministic PRNG (Mulberry32) so every scenario and test is 100% reproducible.
 */
export function nextDeterministicRandom(seed: number): { value: number; nextSeed: number } {
  let t = (seed + 0x6d2b79f5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { value, nextSeed: (seed + 1) | 0 };
}
