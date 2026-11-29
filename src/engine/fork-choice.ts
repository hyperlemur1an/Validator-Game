/**
 * LMD-GHOST Fork Choice Store (Pure TypeScript, BigInt Gwei Weights)
 * Implements onTick, onBlock, onAttestation, Proposer Boost (< 4s cliff),
 * subtree weight propagation, and deterministic getHead tie-breaking.
 */

import {
  ATTESTATION_DEADLINE_SECONDS,
  PROPOSER_SCORE_BOOST,
  SLOTS_PER_EPOCH,
} from './constants';
import { computeEpochAtSlot, formatGweiToEth, getTotalActiveBalance } from './math';
import type {
  Attestation,
  BeaconBlock,
  Checkpoint,
  ForkNode,
  ForkStore,
  SpecTraceEntry,
  Validator,
} from './types';

export const GENESIS_ROOT = '0x0000_genesis';

export function createGenesisForkStore(): ForkStore {
  const genesisCheckpoint: Checkpoint = { epoch: 0, root: GENESIS_ROOT };
  const genesisNode: ForkNode = {
    root: GENESIS_ROOT,
    parentRoot: null,
    slot: 0,
    epoch: 0,
    proposerIndex: 0,
    arrivalTimeSec: 0,
    hasProposerBoost: false,
    proposerBoostWeight: 0n,
    directAttestationWeight: 0n,
    subtreeWeight: 0n,
    peerDasAvailable: true,
    buildSource: 'local',
    executionValueGwei: 0n,
    isCanonical: true,
    isFinalized: true,
    isJustified: true,
    isEquivocation: false,
  };

  const nodes = new Map<string, ForkNode>();
  nodes.set(GENESIS_ROOT, genesisNode);

  return {
    currentSlot: 0,
    timeInSlotSec: 0,
    justifiedCheckpoint: genesisCheckpoint,
    finalizedCheckpoint: genesisCheckpoint,
    proposerBoostRoot: null,
    proposerBoostWeight: 0n,
    nodes,
    latestMessages: new Map(),
  };
}

/**
 * Spec: `on_tick(store, time)`
 * Advances slot clock; resets proposer boost whenever entering a new slot.
 */
export function onTick(store: ForkStore, newSlot: number, timeInSlotSec: number = 0): void {
  if (newSlot > store.currentSlot) {
    // Clear previous slot's proposer boost
    if (store.proposerBoostRoot) {
      const prev = store.nodes.get(store.proposerBoostRoot);
      if (prev) {
        prev.hasProposerBoost = false;
        prev.proposerBoostWeight = 0n;
      }
    }
    store.proposerBoostRoot = null;
    store.proposerBoostWeight = 0n;
    store.currentSlot = newSlot;
  }
  store.timeInSlotSec = timeInSlotSec;
}

/**
 * Compute single-slot Proposer Boost weight:
 * committee_weight = total_active_balance // SLOTS_PER_EPOCH
 * boost = (committee_weight * PROPOSER_SCORE_BOOST) // 100
 */
export function computeProposerBoostWeight(totalActiveBalance: bigint): bigint {
  const committeeWeight = totalActiveBalance / BigInt(SLOTS_PER_EPOCH);
  return (committeeWeight * PROPOSER_SCORE_BOOST) / 100n;
}

/**
 * Spec: `on_block(store, block)`
 * Registers a block into the fork tree and grants Proposer Boost ONLY if:
 * 1) block.slot === store.currentSlot
 * 2) block.arrivalTimeSec < ATTESTATION_DEADLINE_SECONDS (4.0s)
 * 3) block passes PeerDAS availability
 * 4) no proposer boost was already claimed in this slot
 */
export function onBlock(
  store: ForkStore,
  block: BeaconBlock,
  validators: Validator[]
): { grantedBoost: boolean; boostWeight: bigint; trace: SpecTraceEntry } {
  const epoch = computeEpochAtSlot(block.slot);
  const totalActiveBalance = getTotalActiveBalance(validators, epoch);
  const isTimely =
    block.slot === store.currentSlot &&
    block.arrivalTimeSec < ATTESTATION_DEADLINE_SECONDS &&
    block.peerDas.isDataAvailable &&
    !block.isEquivocation;

  let grantedBoost = false;
  let boostWeight = 0n;

  if (isTimely && store.proposerBoostRoot === null) {
    boostWeight = computeProposerBoostWeight(totalActiveBalance);
    store.proposerBoostRoot = block.root;
    store.proposerBoostWeight = boostWeight;
    grantedBoost = true;
  }

  const node: ForkNode = {
    root: block.root,
    parentRoot: block.parentRoot,
    slot: block.slot,
    epoch: block.epoch,
    proposerIndex: block.proposerIndex,
    arrivalTimeSec: block.arrivalTimeSec,
    hasProposerBoost: grantedBoost,
    proposerBoostWeight: boostWeight,
    directAttestationWeight: 0n,
    subtreeWeight: 0n,
    peerDasAvailable: block.peerDas.isDataAvailable,
    buildSource: block.buildSource,
    executionValueGwei: block.executionValueGwei,
    isCanonical: false,
    isFinalized: false,
    isJustified: false,
    isEquivocation: Boolean(block.isEquivocation),
  };

  store.nodes.set(block.root, node);
  recomputeWeights(store, validators);

  const trace: SpecTraceEntry = {
    id: `fork-onblock-${block.slot}-${block.root}`,
    slot: block.slot,
    epoch: block.epoch,
    specFunction: 'on_block (LMD-GHOST)',
    category: 'FORK_CHOICE',
    deltaGwei: 0n,
    formulaText: grantedBoost
      ? `arrival(${block.arrivalTimeSec.toFixed(2)}s) < 4.00s -> proposer_boost = (total_active / 8) * 40% = ${formatGweiToEth(boostWeight, 2)} ETH`
      : !block.peerDas.isDataAvailable
      ? `PeerDAS UNAVAILABLE -> block excluded from fork-choice head eligibility`
      : `arrival(${block.arrivalTimeSec.toFixed(2)}s) >= 4.00s -> proposer_boost = 0 ETH (LATE BLOCK)`,
    beginnerSummary: grantedBoost
      ? `Block ${block.root.slice(0, 10)} arrived before the 4.0s deadline (${block.arrivalTimeSec.toFixed(2)}s), earning a temporary ${formatGweiToEth(boostWeight, 1)} ETH Proposer Boost in LMD-GHOST.`
      : !block.peerDas.isDataAvailable
      ? `Block ${block.root.slice(0, 10)} failed PeerDAS availability checks, so honest nodes refuse to treat it as canonical.`
      : `Block ${block.root.slice(0, 10)} arrived late (${block.arrivalTimeSec.toFixed(2)}s >= 4.0s) and LOST Proposer Boost, making it vulnerable to a 1-slot reorg!`,
    mainnetNote:
      'Proposer Boost equals 40% of one slot committee weight and expires at the next slot boundary.',
  };

  return { grantedBoost, boostWeight, trace };
}

/**
 * Spec: `on_attestation(store, attestation)`
 * Updates latest LMD-GHOST vote for the attesting validator if newer than their previous message.
 */
export function onAttestation(store: ForkStore, attestation: Attestation): void {
  if (!store.nodes.has(attestation.beaconBlockRoot)) return;
  const existing = store.latestMessages.get(attestation.validatorIndex);
  if (!existing || attestation.target.epoch >= existing.epoch) {
    store.latestMessages.set(attestation.validatorIndex, {
      root: attestation.beaconBlockRoot,
      epoch: attestation.target.epoch,
    });
  }
}

/**
 * Recompute direct attestation weight, subtree weight, and canonical chain flags across the DAG.
 */
export function recomputeWeights(store: ForkStore, validators: Validator[]): string {
  const currentEpoch = computeEpochAtSlot(store.currentSlot);

  // Reset node weights and canonical flags
  for (const node of store.nodes.values()) {
    node.directAttestationWeight = 0n;
    node.subtreeWeight = 0n;
    node.isCanonical = false;
    node.isFinalized = node.root === store.finalizedCheckpoint.root;
    node.isJustified = node.root === store.justifiedCheckpoint.root;
  }

  // Accumulate latest unslashed active validator votes onto their voted block
  for (const [validatorIndex, msg] of store.latestMessages.entries()) {
    const v = validators[validatorIndex];
    if (!v || v.slashed) continue;
    if (v.activationEpoch > currentEpoch || v.exitEpoch <= currentEpoch) continue;
    const node = store.nodes.get(msg.root);
    if (node) {
      node.directAttestationWeight += v.effectiveBalance;
    }
  }

  // Propagate direct weights + proposer boost upwards to ancestors (sorted deepest slot first)
  const sortedDesc = Array.from(store.nodes.values()).sort((a, b) => b.slot - a.slot);
  for (const node of sortedDesc) {
    // Only data-available blocks contribute to subtree head score
    const ownBoost =
      store.proposerBoostRoot === node.root && node.peerDasAvailable
        ? store.proposerBoostWeight
        : 0n;
    node.hasProposerBoost = ownBoost > 0n;
    node.proposerBoostWeight = ownBoost;
    node.subtreeWeight += node.directAttestationWeight + ownBoost;

    if (node.parentRoot) {
      const parent = store.nodes.get(node.parentRoot);
      if (parent) {
        parent.subtreeWeight += node.subtreeWeight;
      }
    }
  }

  // Walk LMD-GHOST from justified checkpoint root downwards to find canonical head
  const headRoot = getHead(store);
  let cursor: string | null = headRoot;
  while (cursor) {
    const node = store.nodes.get(cursor);
    if (!node) break;
    node.isCanonical = true;
    cursor = node.parentRoot;
  }

  return headRoot;
}

/**
 * Spec: `get_head(store)`
 * Starts at justified checkpoint root and greedily selects the heaviest valid (PeerDAS-available) child.
 * Tie-breaker: lexicographically higher block root (exact Ethereum spec rule).
 */
export function getHead(store: ForkStore): string {
  const startRoot = store.nodes.has(store.justifiedCheckpoint.root)
    ? store.justifiedCheckpoint.root
    : GENESIS_ROOT;

  // Build adjacency list of valid children
  const childrenByParent = new Map<string, ForkNode[]>();
  for (const node of store.nodes.values()) {
    if (!node.parentRoot) continue;
    // Honest fork choice ignores blocks whose PeerDAS data is unavailable
    if (!node.peerDasAvailable) continue;
    const list = childrenByParent.get(node.parentRoot) ?? [];
    list.push(node);
    childrenByParent.set(node.parentRoot, list);
  }

  let head = startRoot;
  while (true) {
    const children = childrenByParent.get(head);
    if (!children || children.length === 0) break;

    children.sort((a, b) => {
      if (b.subtreeWeight > a.subtreeWeight) return 1;
      if (b.subtreeWeight < a.subtreeWeight) return -1;
      return b.root.localeCompare(a.root);
    });
    head = children[0].root;
  }

  return head;
}

/**
 * Return recent fork nodes (within last `windowSlots` slots) for the Fork Tree Visualizer.
 */
export function getRecentForkNodes(store: ForkStore, windowSlots: number = 14): ForkNode[] {
  const minSlot = Math.max(0, store.currentSlot - windowSlots);
  return Array.from(store.nodes.values())
    .filter((n) => n.slot >= minSlot || n.root === store.finalizedCheckpoint.root)
    .sort((a, b) => a.slot - b.slot || a.root.localeCompare(b.root));
}

/**
 * Check if `ancestorRoot` is an ancestor of `descendantRoot` in the fork tree.
 */
export function isAncestor(
  store: ForkStore,
  ancestorRoot: string,
  descendantRoot: string
): boolean {
  let cursor: string | null = descendantRoot;
  let guard = 0;
  while (cursor && guard < 10_000) {
    if (cursor === ancestorRoot) return true;
    const node = store.nodes.get(cursor);
    if (!node) return false;
    cursor = node.parentRoot;
    guard++;
  }
  return false;
}
