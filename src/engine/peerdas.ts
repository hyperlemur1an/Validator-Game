/**
 * Fusaka (Fulu) EIP-7594 PeerDAS Data Column Custody & Sampling Simulation
 * Models 128 data columns per block, validator custody scaling with effective balance
 * (minimum 4 columns, scaling +4 per 32 ETH tier, or 128 in Supernode mode),
 * and peer sampling / bandwidth availability checks.
 */

import {
  PEERDAS_BALANCE_PER_CUSTODY_TIER,
  PEERDAS_MIN_CUSTODY_COLUMNS,
  PEERDAS_NUMBER_OF_COLUMNS,
  PEERDAS_SAMPLES_PER_SLOT,
  PEERDAS_SUPERNODE_COLUMNS,
} from './constants';
import { formatGweiToEth } from './math';
import type { DataColumnStatus, SpecTraceEntry } from './types';

/**
 * Determine how many of the 128 PeerDAS data columns a validator must custody.
 * - Standard 32 ETH validator: 4 columns
 * - Compounded 64 ETH validator: 8 columns (scales +4 per 32 ETH tier up to 128)
 * - Supernode mode: all 128 columns
 */
export function getRequiredCustodyCount(
  effectiveBalanceGwei: bigint,
  supernodeMode: boolean
): number {
  if (supernodeMode) return PEERDAS_SUPERNODE_COLUMNS;
  const tiers = Number(effectiveBalanceGwei / PEERDAS_BALANCE_PER_CUSTODY_TIER);
  const scaled = Math.max(1, tiers) * PEERDAS_MIN_CUSTODY_COLUMNS;
  return Math.min(PEERDAS_NUMBER_OF_COLUMNS, Math.max(PEERDAS_MIN_CUSTODY_COLUMNS, scaled));
}

/**
 * Deterministically assign specific column indices (0..127) to a validator's custody set.
 */
export function getCustodyColumnsForValidator(
  validatorIndex: number,
  effectiveBalanceGwei: bigint,
  supernodeMode: boolean
): number[] {
  const count = getRequiredCustodyCount(effectiveBalanceGwei, supernodeMode);
  if (count >= PEERDAS_NUMBER_OF_COLUMNS) {
    return Array.from({ length: PEERDAS_NUMBER_OF_COLUMNS }, (_, i) => i);
  }
  const cols: number[] = [];
  const stride = 17; // coprime to 128 so columns spread across subnets
  const start = (validatorIndex * 11) % PEERDAS_NUMBER_OF_COLUMNS;
  for (let i = 0; i < count; i++) {
    cols.push((start + i * stride) % PEERDAS_NUMBER_OF_COLUMNS);
  }
  return cols.sort((a, b) => a - b);
}

/**
 * Evaluate PeerDAS data availability for a block at `slot`.
 */
export function evaluatePeerDasAvailability(params: {
  slot: number;
  epoch: number;
  validatorIndex: number;
  effectiveBalanceGwei: bigint;
  supernodeMode: boolean;
  blobCount: number;
  /** Number of columns withheld by malicious proposer or missing from p2p network */
  withheldColumnCount: number;
  /** Force specific custody columns to be missing (used in Scenario 8 & Sandbox) */
  forceCustodyWithhold?: boolean;
  /** Node bandwidth cap in Mbps */
  bandwidthCapMbps: number;
  /** Current peer count */
  peerCount: number;
}): {
  status: DataColumnStatus;
  estimatedBandwidthMbps: number;
  trace: SpecTraceEntry;
} {
  const {
    slot,
    epoch,
    validatorIndex,
    effectiveBalanceGwei,
    supernodeMode,
    blobCount,
    withheldColumnCount,
    forceCustodyWithhold = false,
    bandwidthCapMbps,
    peerCount,
  } = params;

  const custodyRequired = getCustodyColumnsForValidator(
    validatorIndex,
    effectiveBalanceGwei,
    supernodeMode
  );

  // Estimate bandwidth needed: ~0.45 Mbps per custody column per blob batch + base p2p
  const estimatedBandwidthMbps = Math.round(
    4 + custodyRequired.length * Math.max(1, blobCount) * 0.35
  );
  const bandwidthSaturated =
    estimatedBandwidthMbps > bandwidthCapMbps || peerCount < 12;

  const missingSet = new Set<number>();

  if (forceCustodyWithhold && custodyRequired.length > 0) {
    // Withhold at least 2 of the player's own custody columns plus additional columns
    const targetMissing = Math.max(withheldColumnCount, 2);
    for (let i = 0; i < Math.min(2, custodyRequired.length); i++) {
      missingSet.add(custodyRequired[i]);
    }
    let cursor = (slot * 13) % PEERDAS_NUMBER_OF_COLUMNS;
    while (missingSet.size < Math.min(targetMissing, PEERDAS_NUMBER_OF_COLUMNS)) {
      missingSet.add(cursor);
      cursor = (cursor + 7) % PEERDAS_NUMBER_OF_COLUMNS;
    }
  } else if (withheldColumnCount > 0) {
    let cursor = (slot * 19 + 5) % PEERDAS_NUMBER_OF_COLUMNS;
    for (let i = 0; i < Math.min(withheldColumnCount, PEERDAS_NUMBER_OF_COLUMNS); i++) {
      missingSet.add(cursor);
      cursor = (cursor + 5) % PEERDAS_NUMBER_OF_COLUMNS;
    }
  }

  // If bandwidth is saturated, fail to download the tail custody columns in time
  if (bandwidthSaturated && custodyRequired.length > 0) {
    const dropped = Math.max(1, Math.floor(custodyRequired.length / 3));
    for (let i = custodyRequired.length - dropped; i < custodyRequired.length; i++) {
      missingSet.add(custodyRequired[i]);
    }
  }

  const availableColumns: number[] = [];
  const missingColumns: number[] = [];
  for (let col = 0; col < PEERDAS_NUMBER_OF_COLUMNS; col++) {
    if (missingSet.has(col)) {
      missingColumns.push(col);
    } else {
      availableColumns.push(col);
    }
  }

  const custodyAvailable = custodyRequired.filter((c) => !missingSet.has(c));
  const custodyMissing = custodyRequired.filter((c) => missingSet.has(c));

  // Random deterministic samples for PeerDAS availability probing
  const sampledColumns: number[] = [];
  for (let i = 0; i < PEERDAS_SAMPLES_PER_SLOT; i++) {
    sampledColumns.push((slot * 29 + i * 13) % PEERDAS_NUMBER_OF_COLUMNS);
  }
  const sampleMiss = sampledColumns.some((c) => missingSet.has(c));

  // Block is data-available ONLY if all required custody columns arrived, no sample missed,
  // and at least 64 columns (>= 50% Reed-Solomon reconstruction threshold) are present globally
  const isDataAvailable =
    custodyMissing.length === 0 &&
    !sampleMiss &&
    availableColumns.length >= PEERDAS_NUMBER_OF_COLUMNS / 2 &&
    !bandwidthSaturated;

  const status: DataColumnStatus = {
    totalColumns: PEERDAS_NUMBER_OF_COLUMNS,
    availableColumns,
    missingColumns,
    custodyRequired,
    custodyAvailable,
    custodyMissing,
    sampledColumns,
    isDataAvailable,
    bandwidthSaturated,
    blobCount,
  };

  const trace: SpecTraceEntry = {
    id: `peerdas-${slot}-${validatorIndex}`,
    slot,
    epoch,
    specFunction: 'is_data_available (EIP-7594 PeerDAS)',
    category: 'PEERGAS_DAS',
    deltaGwei: 0n,
    formulaText: `custody_count = ${supernodeMode ? '128 (SUPERNODE)' : `max(4, floor(${formatGweiToEth(effectiveBalanceGwei, 0)} ETH / 32 ETH) * 4) = ${custodyRequired.length}`} | available=${custodyAvailable.length}/${custodyRequired.length} custody cols, ${availableColumns.length}/128 global cols | bw=${estimatedBandwidthMbps}/${bandwidthCapMbps} Mbps`,
    beginnerSummary: isDataAvailable
      ? `PeerDAS verified ${custodyAvailable.length}/${custodyRequired.length} required data columns across ${blobCount} blobs. The block's rollup data is available and safe to attest.`
      : bandwidthSaturated
      ? `Local bandwidth (${bandwidthCapMbps} Mbps cap vs ${estimatedBandwidthMbps} Mbps needed) saturated while downloading PeerDAS columns. Raise bandwidth cap or drop Supernode mode.`
      : `PeerDAS Data Availability FAILED: ${custodyMissing.length} required custody column(s) [${custodyMissing.slice(0, 4).join(', ')}] were withheld! Honest validators must NOT attest to unavailable blocks.`,
    mainnetNote:
      'Fusaka (EIP-7594) splits extended blob data into 128 erasure-coded columns so validators verify data availability by sampling a small subset instead of downloading every blob.',
  };

  return { status, estimatedBandwidthMbps, trace };
}
