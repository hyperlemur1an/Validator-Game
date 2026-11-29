/**
 * Ethereum Consensus Spec Constants (Pectra / Electra + Fusaka / Fulu)
 * Scaled with the official `minimal` preset so epochs resolve cleanly during gameplay
 * while preserving 100% of real consensus rules in bigint Gwei precision.
 */

export const SLOTS_PER_EPOCH = 8;
export const MAINNET_SLOTS_PER_EPOCH = 32;
export const SECONDS_PER_SLOT = 12;
export const ATTESTATION_DEADLINE_SECONDS = 4; // SECONDS_PER_SLOT / 3

export const DEFAULT_ACTIVE_VALIDATORS = 64;
export const MAX_SANDBOX_VALIDATORS = 128;

// Balances & Increments (bigint Gwei — 1 ETH = 1_000_000_000n Gwei)
export const GWEI_PER_ETH = 1_000_000_000n;
export const EFFECTIVE_BALANCE_INCREMENT = 1_000_000_000n;
export const MIN_ACTIVATION_BALANCE = 32_000_000_000n;
export const MAX_EFFECTIVE_BALANCE_0X01 = 32_000_000_000n;
export const MAX_EFFECTIVE_BALANCE_ELECTRA = 2_048_000_000_000n; // EIP-7251 (0x02)
export const EJECTION_BALANCE = 16_000_000_000n;

// Reward & Hysteresis Constants
export const BASE_REWARD_FACTOR = 64n;
export const HYSTERESIS_QUOTIENT = 4n;
export const HYSTERESIS_DOWNWARD_MULTIPLIER = 1n; // 0.25 ETH
export const HYSTERESIS_UPWARD_MULTIPLIER = 5n;   // 1.25 ETH

export const HYSTERESIS_INCREMENT = EFFECTIVE_BALANCE_INCREMENT / HYSTERESIS_QUOTIENT; // 250_000_000n
export const HYSTERESIS_DOWNWARD_THRESHOLD =
  HYSTERESIS_INCREMENT * HYSTERESIS_DOWNWARD_MULTIPLIER; // 0.25 ETH
export const HYSTERESIS_UPWARD_THRESHOLD =
  HYSTERESIS_INCREMENT * HYSTERESIS_UPWARD_MULTIPLIER; // 1.25 ETH

// Altair+ Participation Flag Weights (Sum = 64)
export const TIMELY_SOURCE_WEIGHT = 14n;
export const TIMELY_TARGET_WEIGHT = 26n;
export const TIMELY_HEAD_WEIGHT = 14n;
export const SYNC_REWARD_WEIGHT = 2n;
export const PROPOSER_WEIGHT = 8n;
export const WEIGHT_DENOMINATOR = 64n;

// Derived spec constant: (WEIGHT_DENOMINATOR - PROPOSER_WEIGHT) * WEIGHT_DENOMINATOR / PROPOSER_WEIGHT = 448
export const PROPOSER_REWARD_DENOMINATOR =
  ((WEIGHT_DENOMINATOR - PROPOSER_WEIGHT) * WEIGHT_DENOMINATOR) / PROPOSER_WEIGHT;

// Participation Flag Bitmasks
export const TIMELY_SOURCE_FLAG_INDEX = 0;
export const TIMELY_TARGET_FLAG_INDEX = 1;
export const TIMELY_HEAD_FLAG_INDEX = 2;

export const TIMELY_SOURCE_FLAG = 1 << TIMELY_SOURCE_FLAG_INDEX;
export const TIMELY_TARGET_FLAG = 1 << TIMELY_TARGET_FLAG_INDEX;
export const TIMELY_HEAD_FLAG = 1 << TIMELY_HEAD_FLAG_INDEX;

// Sync Committee (minimal preset)
export const SYNC_COMMITTEE_SIZE = 16;
export const EPOCHS_PER_SYNC_COMMITTEE_PERIOD = 8;

// Inactivity Leak (Bellatrix+ / minimal simulation scaling)
export const MIN_EPOCHS_TO_INACTIVITY_PENALTY = 4;
export const INACTIVITY_SCORE_BIAS = 4n;
export const INACTIVITY_SCORE_RECOVERY_RATE = 16n;
export const INACTIVITY_PENALTY_QUOTIENT_BELLATRIX = 16_777_216n; // 2^24 mainnet constant
/**
 * Scaled quotient for minimal-preset interactive play (16_777_216 / 131_072 = 128).
 * Preserves the exact quadratic drain formula while letting a 42% offline crisis
 * resolve in ~9 leak epochs instead of ~18 real-world days.
 */
export const INACTIVITY_PENALTY_QUOTIENT_MINIMAL_SIM = 128n;
export const INACTIVITY_PENALTY_SCALE_FACTOR =
  INACTIVITY_PENALTY_QUOTIENT_BELLATRIX / INACTIVITY_PENALTY_QUOTIENT_MINIMAL_SIM;

// Pectra (Electra) Slashing Constants
export const MIN_SLASHING_PENALTY_QUOTIENT_ELECTRA = 4096n; // 1/4096 initial slash (down from 1/32 pre-Pectra)
export const WHISTLEBLOWER_REWARD_QUOTIENT_ELECTRA = 4096n;
export const PROPORTIONAL_SLASHING_MULTIPLIER_BELLATRIX = 3n;
export const EPOCHS_PER_SLASHINGS_VECTOR = 64; // minimal preset (mainnet = 8192)
export const MIN_VALIDATOR_WITHDRAWABILITY_DELAY = 4; // minimal gameplay delay (epochs)

// Fork Choice (LMD-GHOST)
export const PROPOSER_SCORE_BOOST = 40n; // 40% of single-slot committee weight

// Fusaka (Fulu) PeerDAS Constants (EIP-7594)
export const PEERDAS_NUMBER_OF_COLUMNS = 128;
export const PEERDAS_MIN_CUSTODY_COLUMNS = 4;
export const PEERDAS_SUPERNODE_COLUMNS = 128;
export const PEERDAS_SAMPLES_PER_SLOT = 8;
export const PEERDAS_BALANCE_PER_CUSTODY_TIER = 32_000_000_000n; // +4 cols per 32 ETH tier

// Special Epoch Sentinel
export const FAR_FUTURE_EPOCH = Number.MAX_SAFE_INTEGER;

// Annualization constants for APR calculation
export const SECONDS_PER_YEAR = 31_556_952;
export const MINIMAL_EPOCHS_PER_YEAR = Math.floor(
  SECONDS_PER_YEAR / (SLOTS_PER_EPOCH * SECONDS_PER_SLOT)
);
export const MAINNET_EPOCHS_PER_YEAR = Math.floor(
  SECONDS_PER_YEAR / (MAINNET_SLOTS_PER_EPOCH * SECONDS_PER_SLOT)
);
