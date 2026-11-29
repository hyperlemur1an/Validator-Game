/**
 * Core Ethereum Consensus Engine Types (Pure TypeScript — Zero UI/Framework Imports)
 */

export type WithdrawalCredentialsType = '0x01' | '0x02';

export type ConsensusClientId = 'lighthouse' | 'prysm' | 'teku' | 'nimbus';
export type ExecutionClientId = 'geth' | 'nethermind' | 'reth';

export type PeerCohortType = 'honest' | 'supermajority_buggy' | 'delayed' | 'adversarial';

export type ValidatorStatus =
  | 'ACTIVE'
  | 'SYNC_CMTE'
  | 'OFFLINE'
  | 'SLASHED'
  | 'EXITING'
  | 'EXITED';

export interface Checkpoint {
  epoch: number;
  root: string;
}

export interface Validator {
  index: number;
  pubkey: string;
  label: string;
  isPlayer: boolean;
  cohort: PeerCohortType;
  consensusClient: ConsensusClientId;
  executionClient: ExecutionClientId;
  withdrawalCredentials: WithdrawalCredentialsType;
  /** Actual balance in Gwei (bigint) */
  balance: bigint;
  /** Effective balance in Gwei (bigint, integer ETH increments, subject to hysteresis) */
  effectiveBalance: bigint;
  slashed: boolean;
  activationEpoch: number;
  exitEpoch: number;
  withdrawableEpoch: number;
  /** Online status for current slot */
  online: boolean;
  /** Accumulated inactivity score (increases during inactivity leak when offline) */
  inactivityScore: bigint;
  /** Cumulative execution-layer MEV / priority fee earnings (swept to wallet) */
  executionRewardsGwei: bigint;
  /** Slashing history metadata (if slashed) */
  slashingEvent?: SlashingRecord;
}

export interface SlashingRecord {
  offense: SlashingOffense;
  slot: number;
  epoch: number;
  slashedValidatorIndex: number;
  whistleblowerIndex: number;
  proposerIndex: number;
  initialPenaltyGwei: bigint;
  whistleblowerRewardGwei: bigint;
  proposerRewardGwei: bigint;
  correlationPenaltyGwei: bigint;
  correlatedSlashedRatioPct: number;
  exitEpoch: number;
  withdrawableEpoch: number;
  finalBalanceGwei: bigint;
}

export type SlashingOffense = 'DOUBLE_PROPOSAL' | 'DOUBLE_VOTE' | 'SURROUND_VOTE';

export interface DataColumnStatus {
  totalColumns: number;
  availableColumns: number[];
  missingColumns: number[];
  custodyRequired: number[];
  custodyAvailable: number[];
  custodyMissing: number[];
  sampledColumns: number[];
  isDataAvailable: boolean;
  bandwidthSaturated: boolean;
  blobCount: number;
}

export interface BeaconBlock {
  root: string;
  parentRoot: string;
  slot: number;
  epoch: number;
  proposerIndex: number;
  /** Arrival time in seconds within the 12s slot (0.0 to 12.0) */
  arrivalTimeSec: number;
  /** Whether the block was built locally or via MEV-Boost relay */
  buildSource: 'local' | 'mev_boost';
  /** Execution-layer priority fees + MEV reward in Gwei */
  executionValueGwei: bigint;
  /** Fusaka PeerDAS data availability evaluation */
  peerDas: DataColumnStatus;
  /** True if block was orphaned (not on canonical head) */
  isOrphaned?: boolean;
  /** True if this block represents an equivocating double proposal */
  isEquivocation?: boolean;
}

export interface Attestation {
  slot: number;
  epoch: number;
  validatorIndex: number;
  beaconBlockRoot: string;
  source: Checkpoint;
  target: Checkpoint;
  inclusionDelay: number;
  /** Timing in seconds when attestation was broadcast */
  broadcastTimeSec: number;
}

export interface SlashingProtectionEntry {
  validatorIndex: number;
  signedProposalSlots: number[];
  signedAttestations: Array<{
    sourceEpoch: number;
    targetEpoch: number;
    targetRoot: string;
  }>;
}

export interface ForkNode {
  root: string;
  parentRoot: string | null;
  slot: number;
  epoch: number;
  proposerIndex: number;
  arrivalTimeSec: number;
  hasProposerBoost: boolean;
  proposerBoostWeight: bigint;
  directAttestationWeight: bigint;
  subtreeWeight: bigint;
  peerDasAvailable: boolean;
  buildSource: 'local' | 'mev_boost';
  executionValueGwei: bigint;
  isCanonical: boolean;
  isFinalized: boolean;
  isJustified: boolean;
  isEquivocation: boolean;
}

export interface ForkStore {
  currentSlot: number;
  timeInSlotSec: number;
  justifiedCheckpoint: Checkpoint;
  finalizedCheckpoint: Checkpoint;
  proposerBoostRoot: string | null;
  proposerBoostWeight: bigint;
  nodes: Map<string, ForkNode>;
  /** Latest LMD-GHOST vote per validator index: validatorIndex -> { root, epoch } */
  latestMessages: Map<number, { root: string; epoch: number }>;
}

export type SpecTraceCategory =
  | 'REWARD'
  | 'PENALTY'
  | 'SLASHING'
  | 'FORK_CHOICE'
  | 'FINALITY'
  | 'PEERGAS_DAS'
  | 'MEV'
  | 'HYSTERESIS'
  | 'PECTRA';

export interface SpecTraceEntry {
  id: string;
  slot: number;
  epoch: number;
  specFunction: string;
  category: SpecTraceCategory;
  deltaGwei: bigint;
  formulaText: string;
  beginnerSummary: string;
  mainnetNote?: string;
}

export interface BeaconState {
  slot: number;
  epoch: number;
  validators: Validator[];
  /** Previous epoch participation bitmask per validator index */
  previousEpochParticipation: number[];
  /** Current epoch participation bitmask per validator index */
  currentEpochParticipation: number[];
  /** Justified epochs bitmap (last 4 epochs) */
  justificationBits: [boolean, boolean, boolean, boolean];
  previousJustifiedCheckpoint: Checkpoint;
  currentJustifiedCheckpoint: Checkpoint;
  finalizedCheckpoint: Checkpoint;
  /** Ring buffer of slashed effective balances per epoch (length EPOCHS_PER_SLASHINGS_VECTOR) */
  slashings: bigint[];
  /** Validator indices currently in the Sync Committee */
  syncCommitteeIndices: number[];
  /** Current epoch proposer index schedule (length SLOTS_PER_EPOCH) */
  proposerSchedule: number[];
  /** Latest finalized/canonical blocks indexed by root */
  blocks: Map<string, BeaconBlock>;
  /** Canonical block root per slot */
  canonicalRootsBySlot: Map<number, string>;
  /** Total swept ETH into player's execution wallet (0x01 auto-sweep + EL fees + partial withdrawals) */
  playerWalletGwei: bigint;
  /** Whether chain is currently in an Inactivity Leak */
  inInactivityLeak: boolean;
  /** Unfinalized epochs counter */
  epochsSinceFinality: number;
  /** Cumulative protocol health stats */
  healthMetrics: ProtocolHealthMetrics;
}

export interface ProtocolHealthMetrics {
  localBlocksBuilt: number;
  mevBlocksBuilt: number;
  timelyAttestations: number;
  missedAttestations: number;
  invalidBlocksRejected: number;
  invalidBlocksAttested: number;
  slashingEvents: number;
  clientDiversityBonus: number;
  supernodeActive: boolean;
}

export interface NodeInfrastructure {
  consensusClient: ConsensusClientId;
  executionClient: ExecutionClientId;
  diskUsagePct: number;
  peerCount: number;
  bandwidthMbps: number;
  bandwidthCapMbps: number;
  supernodeMode: boolean;
  slashingProtectionEnabled: boolean;
  slashingProtectionDb: Map<number, SlashingProtectionEntry>;
  maintenanceSlotsRemaining: number;
  maintenanceReason: string | null;
  primaryFrozen: boolean;
  clientBugActive: boolean;
  relayOutageActive: boolean;
}

export type GameMode = 'campaign' | 'endless' | 'sandbox';

export type InterruptKind =
  | 'PROPOSAL_DUTY'
  | 'LATE_BLOCK_FORK'
  | 'MEV_OPPORTUNITY'
  | 'SYNC_DISK_ALERT'
  | 'BACKUP_FAILOVER'
  | 'CLIENT_BUG_LEAK'
  | 'PECTRA_UPGRADE'
  | 'PEERGAS_UNAVAILABLE'
  | 'EQUIVOCATION_WARNING';

export interface InterruptChoice {
  id: string;
  label: string;
  hotkey: string;
  risk: 'SAFE' | 'MODERATE' | 'HIGH' | 'CRITICAL';
  description: string;
  protocolHint: string;
  action: PlayerAction;
}

export interface InterruptPrompt {
  id: string;
  kind: InterruptKind;
  slot: number;
  epoch: number;
  title: string;
  subtitle: string;
  briefing: string;
  glossaryTerms: string[];
  choices: InterruptChoice[];
}

export type PlayerAction =
  | { type: 'ATTEST_CANONICAL'; waitSec?: number }
  | { type: 'ATTEST_BRANCH'; targetRoot: string; waitSec?: number }
  | { type: 'SKIP_DUTY'; reason?: string }
  | {
      type: 'PROPOSE_BLOCK';
      timingDelaySec: number;
      buildSource: 'local' | 'mev_boost';
    }
  | { type: 'FAILOVER_BACKUP'; importSlashingDb: boolean }
  | { type: 'SWITCH_CLIENT'; consensusClient: ConsensusClientId; executionClient?: ExecutionClientId }
  | { type: 'RUN_MAINTENANCE'; kind: 'PRUNE_DISK' | 'RESTART_CLIENT' }
  | { type: 'UPGRADE_0X02'; validatorIndex: number }
  | { type: 'CONSOLIDATE_VALIDATORS'; sourceIndex: number; targetIndex: number }
  | { type: 'TOP_UP_DEPOSIT'; validatorIndex: number; amountGwei: bigint }
  | { type: 'SPAWN_VALIDATOR' }
  | { type: 'PARTIAL_WITHDRAWAL'; validatorIndex: number; amountGwei: bigint }
  | { type: 'VOLUNTARY_EXIT'; validatorIndex: number }
  | { type: 'TOGGLE_SUPERNODE' }
  | { type: 'TOGGLE_SLASHING_PROTECTION' }
  | { type: 'SET_BANDWIDTH_CAP'; capMbps: number }
  | { type: 'TRIGGER_EQUIVOCATION'; offense: SlashingOffense; correlatedPct?: number };

export interface SandboxConfig {
  validatorCount: number;
  offlinePeerPct: number;
  networkLatencyMs: number;
  correlatedSlashingPct: number;
  maliciousLateProposer: boolean;
  missingPeerDasColumns: number;
}

export interface ScenarioObjective {
  id: string;
  label: string;
  completed: boolean;
}

export interface ScenarioDefinition {
  id: string;
  number: string;
  code: string;
  title: string;
  difficulty: 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED';
  summary: string;
  learningGoal: string;
  targetEpochs: number;
  initialValidators: number;
  initialPlayerValidators: number;
  initialWalletGwei: bigint;
  initialDiskPct: number;
  initialConsensusClient: ConsensusClientId;
  initialExecutionClient: ExecutionClientId;
  glossaryTerms: string[];
  badgeCode: string;
  badgeTitle: string;
}

export interface EventFeedItem {
  id: string;
  slot: number;
  epoch: number;
  timestampLabel: string;
  severity: 'INFO' | 'SUCCESS' | 'WARNING' | 'CRITICAL';
  title: string;
  detail: string;
  deltaGwei?: bigint;
  traces: SpecTraceEntry[];
}

export interface SimulationOutcome {
  status: 'RUNNING' | 'VICTORY' | 'FAILED' | 'SLASHED';
  headline: string;
  summary: string;
  decidingRule: string;
  epochsCompleted: number;
  netYieldGwei: bigint;
  aprBps: number;
  healthScore: number;
  unlockedBadge?: { code: string; title: string };
  slashingRecord?: SlashingRecord;
}

export interface SimulatorSnapshot {
  mode: GameMode;
  scenario: ScenarioDefinition | null;
  objectives: ScenarioObjective[];
  state: BeaconState;
  forkStore: ForkStore;
  infra: NodeInfrastructure;
  sandboxConfig: SandboxConfig;
  pendingInterrupt: InterruptPrompt | null;
  eventFeed: EventFeedItem[];
  allTraces: SpecTraceEntry[];
  outcome: SimulationOutcome;
  seed: number;
  turnCount: number;
  /** Active player validator index selected in UI */
  selectedPlayerValidatorIndex: number;
}
