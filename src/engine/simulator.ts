/**
 * Deterministic Turn / Auto-Pilot Controller & Interrupt Engine (`ValidatorSimulator`)
 * Orchestrates LMD-GHOST fork choice, Pectra/Fusaka state transition, PeerDAS checks,
 * MEV quotes, 8 scripted campaign scenarios, Endless Mode, and Attack Sandbox.
 *
 * Pure TypeScript — ZERO React/Next/DOM imports. Executes turns in < 5ms.
 */

import {
  ATTESTATION_DEADLINE_SECONDS,
  DEFAULT_ACTIVE_VALIDATORS,
  FAR_FUTURE_EPOCH,
  GWEI_PER_ETH,
  MAINNET_EPOCHS_PER_YEAR,
  MIN_ACTIVATION_BALANCE,
  SLOTS_PER_EPOCH,
} from './constants';
import {
  createGenesisForkStore,
  GENESIS_ROOT,
  getHead,
  onAttestation,
  onBlock,
  onTick,
  recomputeWeights,
} from './fork-choice';
import {
  computeCorrelatedSlashingPenalty,
  computeEpochAtSlot,
  computeInitialSlashingPenalty,
  formatGweiToEth,
  formatSignedGweiToEth,
  getTotalActiveBalance,
  isActiveValidator,
  nextDeterministicRandom,
} from './math';
import { evaluateProposalBuild, generateMevBidQuote, type MevBidQuote } from './mev';
import { evaluatePeerDasAvailability, getRequiredCustodyCount } from './peerdas';
import { CONSENSUS_CLIENTS, createValidatorSet } from './peers';
import {
  CAMPAIGN_SCENARIOS,
  DEFAULT_SANDBOX_CONFIG,
  getScenarioById,
} from './scenarios';
import {
  consolidateValidators,
  createGenesisBeaconState,
  processBlock,
  processSlots,
  slashValidator,
  topUpValidatorDeposit,
  triggerPartialWithdrawal,
  triggerVoluntaryExit,
  upgradeCredentialsTo0x02,
} from './state-transition';
import type {
  Attestation,
  BeaconBlock,
  BeaconState,
  ConsensusClientId,
  EventFeedItem,
  ExecutionClientId,
  ForkStore,
  GameMode,
  InterruptPrompt,
  NodeInfrastructure,
  PlayerAction,
  SandboxConfig,
  ScenarioDefinition,
  ScenarioObjective,
  SimulationOutcome,
  SimulatorSnapshot,
  SlashingOffense,
  SpecTraceEntry,
  Validator,
} from './types';

function makeBlockRoot(slot: number, proposerIndex: number, suffix: string = 'a'): string {
  const s = slot.toString(16).padStart(4, '0');
  const p = proposerIndex.toString(16).padStart(2, '0');
  return `0x${s}${p}_${suffix}`;
}

export class ValidatorSimulator {
  private mode: GameMode;
  private scenario: ScenarioDefinition | null;
  private objectives: ScenarioObjective[] = [];
  private state: BeaconState;
  private forkStore: ForkStore;
  private infra: NodeInfrastructure;
  private sandboxConfig: SandboxConfig;
  private pendingInterrupt: InterruptPrompt | null = null;
  private pendingMevQuote: MevBidQuote | null = null;
  private pendingCompetingBlock: BeaconBlock | null = null;
  private pendingUnavailableBlock: BeaconBlock | null = null;
  private eventFeed: EventFeedItem[] = [];
  private allTraces: SpecTraceEntry[] = [];
  private outcome: SimulationOutcome;
  private seed: number;
  private turnCount = 0;
  private selectedPlayerValidatorIndex = 0;
  private initialTotalPlayerStakeGwei = 0n;
  private scenarioFlags = new Set<string>();
  private leakTriggeredInScenario = false;
  private customPeerOfflineOverridePct: number | null = null;

  constructor(params: {
    mode?: GameMode;
    scenarioId?: string;
    seed?: number;
    sandboxConfig?: Partial<SandboxConfig>;
  } = {}) {
    this.mode = params.mode ?? 'campaign';
    this.seed = params.seed ?? 42069;
    this.sandboxConfig = { ...DEFAULT_SANDBOX_CONFIG, ...params.sandboxConfig };

    const chosenScenario =
      this.mode === 'campaign'
        ? getScenarioById(params.scenarioId ?? CAMPAIGN_SCENARIOS[0].id) ??
          CAMPAIGN_SCENARIOS[0]
        : null;
    this.scenario = chosenScenario;

    const totalValidators =
      this.mode === 'sandbox'
        ? Math.min(128, Math.max(16, this.sandboxConfig.validatorCount))
        : chosenScenario?.initialValidators ?? DEFAULT_ACTIVE_VALIDATORS;

    const playerCount = chosenScenario?.initialPlayerValidators ?? 1;
    const consensusClient: ConsensusClientId =
      chosenScenario?.initialConsensusClient ?? 'lighthouse';
    const executionClient: ExecutionClientId =
      chosenScenario?.initialExecutionClient ?? 'geth';
    const walletGwei =
      chosenScenario?.initialWalletGwei ??
      (this.mode === 'endless' ? 36n * GWEI_PER_ETH : 64n * GWEI_PER_ETH);

    const valRes = createValidatorSet({
      totalCount: totalValidators,
      playerCount,
      playerConsensusClient: consensusClient,
      playerExecutionClient: executionClient,
      seed: this.seed,
    });
    this.seed = valRes.nextSeed;

    const forcedEpoch0Proposers = this.getForcedProposersForEpoch(0);
    const forceSync = chosenScenario?.id === 'scenario_04_sync_committee';

    const stateRes = createGenesisBeaconState({
      validators: valRes.validators,
      initialWalletGwei: walletGwei,
      seed: this.seed,
      forcePlayerInSyncCommittee: forceSync,
      forcedEpoch0Proposers,
    });
    this.state = stateRes.state;
    this.seed = stateRes.nextSeed;

    this.forkStore = createGenesisForkStore();
    this.infra = {
      consensusClient,
      executionClient,
      diskUsagePct: chosenScenario?.initialDiskPct ?? 46,
      peerCount: 48,
      bandwidthMbps: 14,
      bandwidthCapMbps: 100,
      supernodeMode: false,
      slashingProtectionEnabled: true,
      slashingProtectionDb: new Map(),
      maintenanceSlotsRemaining: 0,
      maintenanceReason: null,
      primaryFrozen: false,
      clientBugActive: false,
      relayOutageActive: false,
    };

    for (let i = 0; i < playerCount; i++) {
      this.infra.slashingProtectionDb.set(i, {
        validatorIndex: i,
        signedProposalSlots: [],
        signedAttestations: [],
      });
    }

    this.initialTotalPlayerStakeGwei = this.getTotalPlayerBalanceAndWallet();
    this.objectives = this.buildInitialObjectives();
    this.outcome = this.computeOutcome('RUNNING');

    this.pushFeed({
      severity: 'INFO',
      title:
        this.mode === 'campaign' && chosenScenario
          ? `MISSION ${chosenScenario.number} // ${chosenScenario.title} INITIALIZED`
          : this.mode === 'endless'
          ? 'ENDLESS OPERATOR (IRONMAN) ONLINE'
          : 'ATTACK & SLASHING LAB (SANDBOX) ARMED',
      detail:
        chosenScenario?.summary ??
        (this.mode === 'endless'
          ? 'Manage your validator fleet against random mainnet hazards. Maximize Net Yield and Protocol Health.'
          : 'Zero guardrails. Inject slashing offenses, correlation cascades, late blocks, and PeerDAS failures directly.'),
      traces: [],
    });

    // Advance immediately into Slot 1 so player starts actively at Slot 1
    this.state.slot = 1;
    this.forkStore.currentSlot = 1;
  }

  private getForcedProposersForEpoch(epoch: number): Map<number, number> | undefined {
    if (!this.scenario) return undefined;
    const map = new Map<number, number>();
    if (this.scenario.id === 'scenario_01_genesis_boot' && epoch === 0) {
      map.set(3, 0); // Player proposes at Slot 3
    } else if (this.scenario.id === 'scenario_03_mev_temptation') {
      if (epoch === 0) {
        map.set(3, 0);
        map.set(6, 0);
      } else if (epoch === 1) {
        map.set(2, 0);
      }
    }
    return map.size > 0 ? map : undefined;
  }

  private buildInitialObjectives(): ScenarioObjective[] {
    if (!this.scenario) return [];
    switch (this.scenario.id) {
      case 'scenario_01_genesis_boot':
        return [
          { id: 'propose_first', label: 'Propose your first canonical block (Slot 3)', completed: false },
          { id: 'reach_finality', label: 'Witness Casper FFG Finality advance past Genesis', completed: false },
          { id: 'complete_epochs', label: 'Complete 3 epochs with active validator', completed: false },
        ];
      case 'scenario_02_four_second_cliff':
        return [
          { id: 'handle_fork', label: 'Resolve the 4-second late-block fork decision', completed: false },
          { id: 'complete_epochs', label: 'Survive 3 epochs following LMD-GHOST canonical head', completed: false },
        ];
      case 'scenario_03_mev_temptation':
        return [
          { id: 'propose_mev', label: 'Navigate high-volatility proposal windows without losing all blocks', completed: false },
          { id: 'complete_epochs', label: 'Finish 3 epochs with positive execution yield', completed: false },
        ];
      case 'scenario_04_sync_committee':
        return [
          { id: 'prune_disk', label: 'Prune disk before hitting 100% crash during Sync Committee', completed: false },
          { id: 'complete_epochs', label: 'Complete 3 epochs of Sync Committee duty', completed: false },
        ];
      case 'scenario_05_backup_trap':
        return [
          { id: 'safe_failover', label: 'Recover from primary node freeze WITHOUT double-signing', completed: false },
          { id: 'complete_epochs', label: 'Reach Epoch 3 with zero slashing events', completed: false },
        ];
      case 'scenario_06_supermajority_leak':
        return [
          { id: 'switch_minority', label: 'Switch off the buggy supermajority client to a minority client', completed: false },
          { id: 'enter_leak', label: 'Endure the quadratic Inactivity Leak online (0% drain)', completed: false },
          { id: 'restore_finality', label: 'Restore Casper FFG finality once online stake crosses 2/3', completed: false },
        ];
      case 'scenario_07_pectra_compounding':
        return [
          { id: 'upgrade_0x02', label: 'Upgrade VAL_000 credentials from 0x01 -> 0x02 (EIP-7251)', completed: false },
          { id: 'consolidate', label: 'Consolidate VAL_001 into VAL_000 (64 ETH Effective Balance)', completed: false },
          { id: 'hysteresis_up', label: 'Top-up balance past +1.25 ETH hysteresis buffer (>= 65 ETH EB)', completed: false },
        ];
      case 'scenario_08_peerdas_crisis':
        return [
          { id: 'reject_unavailable', label: 'Reject block with withheld PeerDAS data columns', completed: false },
          { id: 'complete_epochs', label: 'Complete 3 epochs protecting Data Availability', completed: false },
        ];
      default:
        return [];
    }
  }

  private markObjective(id: string): void {
    const obj = this.objectives.find((o) => o.id === id);
    if (obj) obj.completed = true;
  }

  public getPlayerValidators(): Validator[] {
    return this.state.validators.filter((v) => v.isPlayer);
  }

  public getPrimaryPlayerValidator(): Validator {
    return (
      this.state.validators[this.selectedPlayerValidatorIndex] ??
      this.state.validators.find((v) => v.isPlayer) ??
      this.state.validators[0]
    );
  }

  public selectPlayerValidator(index: number): void {
    if (this.state.validators[index]?.isPlayer) {
      this.selectedPlayerValidatorIndex = index;
    }
  }

  public updateSandboxConfig(patch: Partial<SandboxConfig>): SimulatorSnapshot {
    this.sandboxConfig = { ...this.sandboxConfig, ...patch };
    return this.getSnapshot();
  }

  /**
   * Compute live Sandbox Slashing Preview without mutating state (for the 1%-35% slider).
   */
  public previewCorrelatedSlashing(correlatedPct: number): {
    effectiveBalanceGwei: bigint;
    initialPenaltyGwei: bigint;
    correlationPenaltyGwei: bigint;
    whistleblowerRewardGwei: bigint;
    finalWithdrawableGwei: bigint;
    wipeoutPct: number;
  } {
    const v = this.getPrimaryPlayerValidator();
    const totalActive = getTotalActiveBalance(this.state.validators, this.state.epoch);
    const simulatedSlashed =
      (totalActive * BigInt(Math.round(correlatedPct * 100))) / 10_000n;
    const effectiveSlashed =
      simulatedSlashed > v.effectiveBalance ? simulatedSlashed : v.effectiveBalance;

    const init = computeInitialSlashingPenalty(v.effectiveBalance);
    const corr = computeCorrelatedSlashingPenalty(
      v.effectiveBalance,
      effectiveSlashed,
      totalActive
    );

    const totalLoss = init.initialPenalty + corr.correlationPenalty;
    const finalWithdrawableGwei =
      v.balance > totalLoss ? v.balance - totalLoss : 0n;
    const wipeoutPct = Math.min(
      100,
      Number((totalLoss * 10_000n) / (v.effectiveBalance > 0n ? v.effectiveBalance : 1n)) /
        100
    );

    return {
      effectiveBalanceGwei: v.effectiveBalance,
      initialPenaltyGwei: init.initialPenalty,
      correlationPenaltyGwei: corr.correlationPenalty,
      whistleblowerRewardGwei: init.whistleblowerReward,
      finalWithdrawableGwei,
      wipeoutPct,
    };
  }

  /**
   * Advance one slot automatically. If a tactical decision / scenario interrupt occurs,
   * pauses and populates `pendingInterrupt` BEFORE finalizing the slot!
   */
  public stepSlot(): SimulatorSnapshot {
    if (this.outcome.status !== 'RUNNING') {
      return this.getSnapshot();
    }
    if (this.pendingInterrupt) {
      return this.getSnapshot();
    }

    const slot = this.state.slot;
    const epoch = this.state.epoch;
    onTick(this.forkStore, slot, 0);

    // Check if an interrupt should pause the simulation on this slot
    const interrupt = this.detectSlotInterrupt(slot, epoch);
    if (interrupt) {
      this.pendingInterrupt = interrupt;
      return this.getSnapshot();
    }

    // Otherwise execute routine automated slot
    this.resolveSlotWithAction({ type: 'ATTEST_CANONICAL' });
    return this.getSnapshot();
  }

  /**
   * Apply a player action (either answering a pending interrupt or invoking a Node Ops / Pectra / Sandbox command).
   */
  public applyAction(action: PlayerAction): SimulatorSnapshot {
    // Immediate Node Operations & Pectra / Sandbox commands that don't require an interrupt
    if (
      action.type === 'SWITCH_CLIENT' ||
      action.type === 'RUN_MAINTENANCE' ||
      action.type === 'UPGRADE_0X02' ||
      action.type === 'CONSOLIDATE_VALIDATORS' ||
      action.type === 'TOP_UP_DEPOSIT' ||
      action.type === 'SPAWN_VALIDATOR' ||
      action.type === 'PARTIAL_WITHDRAWAL' ||
      action.type === 'VOLUNTARY_EXIT' ||
      action.type === 'TOGGLE_SUPERNODE' ||
      action.type === 'TOGGLE_SLASHING_PROTECTION' ||
      action.type === 'SET_BANDWIDTH_CAP' ||
      action.type === 'TRIGGER_EQUIVOCATION'
    ) {
      this.handleImmediateOpsAction(action);

      // If this action also answered an open interrupt, advance the paused slot
      if (this.pendingInterrupt) {
        const kind = this.pendingInterrupt.kind;
        const resolvedViaOps =
          (kind === 'SYNC_DISK_ALERT' && action.type === 'RUN_MAINTENANCE') ||
          (kind === 'CLIENT_BUG_LEAK' && action.type === 'SWITCH_CLIENT') ||
          (kind === 'PECTRA_UPGRADE' &&
            (action.type === 'UPGRADE_0X02' || action.type === 'CONSOLIDATE_VALIDATORS'));
        if (resolvedViaOps) {
          this.pendingInterrupt = null;
          this.resolveSlotWithAction({ type: 'ATTEST_CANONICAL' });
        }
      }
      return this.getSnapshot();
    }

    // Slot-resolving action (clears pending interrupt and finishes current slot)
    this.pendingInterrupt = null;
    this.resolveSlotWithAction(action);
    return this.getSnapshot();
  }

  /**
   * Sandbox "FAST-FORWARD EXIT QUEUE": immediately processes slashing exit queue & correlation deduction.
   */
  public fastForwardExitQueue(): SimulatorSnapshot {
    const v = this.getPrimaryPlayerValidator();
    if (!v.slashed) {
      return this.applyAction({
        type: 'TRIGGER_EQUIVOCATION',
        offense: 'DOUBLE_VOTE',
        correlatedPct: this.sandboxConfig.correlatedSlashingPct,
      });
    }

    const targetSlot = (v.withdrawableEpoch + 1) * SLOTS_PER_EPOCH;
    const res = processSlots(this.state, Math.max(this.state.slot + 1, targetSlot), this.seed);
    this.seed = res.nextSeed;
    this.recordTraces(res.traces);

    if (v.slashingEvent) {
      v.slashingEvent.finalBalanceGwei = v.balance;
    }

    this.outcome = this.computeOutcome('SLASHED', v.slashingEvent);
    this.pushFeed({
      severity: 'CRITICAL',
      title: `FAST-FORWARDED EXIT QUEUE -> EPOCH ${this.state.epoch}`,
      detail: `Slashing exit settled. Remaining withdrawable balance: ${formatGweiToEth(v.balance, 4)} ETH.`,
      traces: res.traces,
    });
    return this.getSnapshot();
  }

  private handleImmediateOpsAction(action: PlayerAction): void {
    const traces: SpecTraceEntry[] = [];

    switch (action.type) {
      case 'SWITCH_CLIENT': {
        this.infra.consensusClient = action.consensusClient;
        if (action.executionClient) {
          this.infra.executionClient = action.executionClient;
        }
        for (const v of this.getPlayerValidators()) {
          v.consensusClient = action.consensusClient;
          if (action.executionClient) v.executionClient = action.executionClient;
        }
        this.infra.maintenanceSlotsRemaining = 1;
        this.infra.maintenanceReason = `Switching consensus client to ${CONSENSUS_CLIENTS[action.consensusClient].name}`;
        if (!CONSENSUS_CLIENTS[action.consensusClient].isSupermajority) {
          this.state.healthMetrics.clientDiversityBonus = Math.min(
            20,
            this.state.healthMetrics.clientDiversityBonus + 10
          );
          if (this.scenario?.id === 'scenario_06_supermajority_leak') {
            this.markObjective('switch_minority');
            this.infra.clientBugActive = false;
          }
        }
        this.pushFeed({
          severity: 'SUCCESS',
          title: `CLIENT PAIR -> ${CONSENSUS_CLIENTS[action.consensusClient].name}`,
          detail: `Hot-swapped consensus client (1 slot restart). ${
            CONSENSUS_CLIENTS[action.consensusClient].isSupermajority
              ? 'WARNING: Supermajority client carries correlated bug risk!'
              : 'Minority client active — protected against supermajority bugs.'
          }`,
          traces,
        });
        break;
      }

      case 'RUN_MAINTENANCE': {
        if (action.kind === 'PRUNE_DISK') {
          this.infra.diskUsagePct = 44;
          this.infra.maintenanceSlotsRemaining = 2;
          this.infra.maintenanceReason = 'Execution DB offline pruning';
          this.markObjective('prune_disk');
          this.pushFeed({
            severity: 'INFO',
            title: 'DISK PRUNE STARTED (2 SLOTS OFFLINE)',
            detail: 'Reclaimed disk space down to 44%. Node will miss duties for 2 slots while compacting state.',
            traces,
          });
        } else {
          this.infra.maintenanceSlotsRemaining = 1;
          this.infra.maintenanceReason = 'Client graceful restart';
          this.infra.primaryFrozen = false;
          this.pushFeed({
            severity: 'INFO',
            title: 'NODE RESTART INITIATED (1 SLOT)',
            detail: 'Consensus & Execution clients restarting cleanly.',
            traces,
          });
        }
        break;
      }

      case 'UPGRADE_0X02': {
        const trace = upgradeCredentialsTo0x02(this.state, action.validatorIndex);
        traces.push(trace);
        this.recordTraces(traces);
        this.markObjective('upgrade_0x02');
        this.pushFeed({
          severity: 'SUCCESS',
          title: `PECTRA 0x02 ENABLED ON VAL_${String(action.validatorIndex).padStart(3, '0')}`,
          detail: 'Compounding enabled up to 2,048 ETH (EIP-7251). Auto-sweep disabled.',
          traces,
        });
        break;
      }

      case 'CONSOLIDATE_VALIDATORS': {
        try {
          const trace = consolidateValidators(
            this.state,
            action.sourceIndex,
            action.targetIndex
          );
          traces.push(trace);
          this.recordTraces(traces);
          this.markObjective('consolidate');
          this.selectedPlayerValidatorIndex = action.targetIndex;
          this.pushFeed({
            severity: 'SUCCESS',
            title: `VALIDATORS CONSOLIDATED -> ${formatGweiToEth(this.state.validators[action.targetIndex].effectiveBalance, 0)} ETH`,
            detail: trace.beginnerSummary,
            traces,
          });
        } catch (err) {
          this.pushFeed({
            severity: 'WARNING',
            title: 'CONSOLIDATION REJECTED',
            detail: err instanceof Error ? err.message : 'Consolidation requirements not met.',
            traces: [],
          });
        }
        break;
      }

      case 'TOP_UP_DEPOSIT': {
        try {
          const trace = topUpValidatorDeposit(
            this.state,
            action.validatorIndex,
            action.amountGwei
          );
          traces.push(trace);
          this.recordTraces(traces);
          const v = this.state.validators[action.validatorIndex];
          if (v && v.effectiveBalance >= 65n * GWEI_PER_ETH) {
            this.markObjective('hysteresis_up');
          }
          this.pushFeed({
            severity: 'SUCCESS',
            title: `DEPOSIT TOP-UP +${formatGweiToEth(action.amountGwei, 2)} ETH`,
            detail: trace.beginnerSummary,
            deltaGwei: action.amountGwei,
            traces,
          });
        } catch (err) {
          this.pushFeed({
            severity: 'WARNING',
            title: 'DEPOSIT FAILED',
            detail: err instanceof Error ? err.message : 'Insufficient wallet ETH.',
            traces: [],
          });
        }
        break;
      }

      case 'SPAWN_VALIDATOR': {
        const activePlayerCount = this.getPlayerValidators().filter(
          (v) => v.exitEpoch === FAR_FUTURE_EPOCH
        ).length;
        if (activePlayerCount >= 5) {
          this.pushFeed({
            severity: 'WARNING',
            title: 'FLEET LIMIT REACHED (MAX 5)',
            detail: 'Operator fleet supports up to 5 concurrent validators (or consolidate into 0x02!).',
            traces: [],
          });
          break;
        }
        if (this.state.playerWalletGwei < MIN_ACTIVATION_BALANCE) {
          this.pushFeed({
            severity: 'WARNING',
            title: 'INSUFFICIENT WALLET RESERVE (NEED 32 ETH)',
            detail: `Wallet holds ${formatGweiToEth(this.state.playerWalletGwei, 2)} ETH; spawning a validator requires 32.00 ETH.`,
            traces: [],
          });
          break;
        }

        this.state.playerWalletGwei -= MIN_ACTIVATION_BALANCE;
        const newIdx = this.state.validators.length;
        const newVal: Validator = {
          index: newIdx,
          pubkey: `0x${newIdx.toString(16).padStart(4, '0')}f00d...${(newIdx * 31337).toString(16).slice(-4)}`,
          label: `VAL_${String(newIdx).padStart(3, '0')} [YOU]`,
          isPlayer: true,
          cohort: 'honest',
          consensusClient: this.infra.consensusClient,
          executionClient: this.infra.executionClient,
          withdrawalCredentials: '0x02',
          balance: MIN_ACTIVATION_BALANCE,
          effectiveBalance: MIN_ACTIVATION_BALANCE,
          slashed: false,
          activationEpoch: this.state.epoch,
          exitEpoch: FAR_FUTURE_EPOCH,
          withdrawableEpoch: FAR_FUTURE_EPOCH,
          online: true,
          inactivityScore: 0n,
          executionRewardsGwei: 0n,
        };
        this.state.validators.push(newVal);
        this.state.previousEpochParticipation.push(0);
        this.state.currentEpochParticipation.push(0);
        this.infra.slashingProtectionDb.set(newIdx, {
          validatorIndex: newIdx,
          signedProposalSlots: [],
          signedAttestations: [],
        });
        this.pushFeed({
          severity: 'SUCCESS',
          title: `NEW VALIDATOR DEPLOYED: ${newVal.label}`,
          detail: 'Staked 32.00 ETH with 0x02 compounding credentials.',
          traces: [],
        });
        break;
      }

      case 'PARTIAL_WITHDRAWAL': {
        try {
          const trace = triggerPartialWithdrawal(
            this.state,
            action.validatorIndex,
            action.amountGwei
          );
          traces.push(trace);
          this.recordTraces(traces);
          this.pushFeed({
            severity: 'INFO',
            title: `EIP-7002 PARTIAL WITHDRAWAL`,
            detail: trace.beginnerSummary,
            deltaGwei: trace.deltaGwei,
            traces,
          });
        } catch (err) {
          this.pushFeed({
            severity: 'WARNING',
            title: 'WITHDRAWAL REJECTED',
            detail: err instanceof Error ? err.message : 'Unable to withdraw.',
            traces: [],
          });
        }
        break;
      }

      case 'VOLUNTARY_EXIT': {
        try {
          const trace = triggerVoluntaryExit(this.state, action.validatorIndex);
          traces.push(trace);
          this.recordTraces(traces);
          this.pushFeed({
            severity: 'WARNING',
            title: `EIP-7002 VOLUNTARY EXIT QUEUED`,
            detail: trace.beginnerSummary,
            traces,
          });
        } catch (err) {
          this.pushFeed({
            severity: 'WARNING',
            title: 'EXIT FAILED',
            detail: err instanceof Error ? err.message : 'Exit failed.',
            traces: [],
          });
        }
        break;
      }

      case 'TOGGLE_SUPERNODE': {
        this.infra.supernodeMode = !this.infra.supernodeMode;
        this.state.healthMetrics.supernodeActive = this.infra.supernodeMode;
        this.pushFeed({
          severity: 'INFO',
          title: `PEERDAS SUPERNODE -> ${this.infra.supernodeMode ? 'ENABLED (128/128 COLS)' : 'STANDARD CUSTODY'}`,
          detail: this.infra.supernodeMode
            ? 'Custodying all 128 PeerDAS data columns. Boosts network resilience & Protocol Health Score, but demands higher bandwidth.'
            : 'Reverted to stake-scaled PeerDAS custody columns.',
          traces: [],
        });
        break;
      }

      case 'TOGGLE_SLASHING_PROTECTION': {
        this.infra.slashingProtectionEnabled = !this.infra.slashingProtectionEnabled;
        this.pushFeed({
          severity: this.infra.slashingProtectionEnabled ? 'SUCCESS' : 'WARNING',
          title: `SLASHING_PROTECTION.DB -> ${this.infra.slashingProtectionEnabled ? 'ARMED' : 'DISARMED [DANGER]'}`,
          detail: this.infra.slashingProtectionEnabled
            ? 'Local slashing protection database will block accidental double-proposals and double-votes.'
            : 'WARNING: Slashing protection disabled! Failovers or conflicting signs can now slash your stake.',
          traces: [],
        });
        break;
      }

      case 'SET_BANDWIDTH_CAP': {
        this.infra.bandwidthCapMbps = Math.max(10, Math.min(500, action.capMbps));
        this.pushFeed({
          severity: 'INFO',
          title: `BANDWIDTH CAP -> ${this.infra.bandwidthCapMbps} Mbps`,
          detail: `Updated local P2P / PeerDAS download ceiling to ${this.infra.bandwidthCapMbps} Mbps.`,
          traces: [],
        });
        break;
      }

      case 'TRIGGER_EQUIVOCATION': {
        const player = this.getPrimaryPlayerValidator();
        if (player.slashed) {
          this.pushFeed({
            severity: 'WARNING',
            title: 'VALIDATOR ALREADY SLASHED',
            detail: 'Reset or switch scenario to test another slashing offense.',
            traces: [],
          });
          break;
        }
        const correlatedPct =
          action.correlatedPct ??
          (this.mode === 'sandbox' ? this.sandboxConfig.correlatedSlashingPct : 2);
        const whistleblowerIndex = this.state.validators.find((v) => !v.isPlayer)?.index ?? 1;

        // If double proposal, also insert an equivocating sibling block on the fork tree!
        if (action.offense === 'DOUBLE_PROPOSAL') {
          const headRoot = getHead(this.forkStore);
          const peerDasRes = evaluatePeerDasAvailability({
            slot: this.state.slot,
            epoch: this.state.epoch,
            validatorIndex: player.index,
            effectiveBalanceGwei: player.effectiveBalance,
            supernodeMode: this.infra.supernodeMode,
            blobCount: 4,
            withheldColumnCount: 0,
            bandwidthCapMbps: this.infra.bandwidthCapMbps,
            peerCount: this.infra.peerCount,
          });
          const eqBlock: BeaconBlock = {
            root: makeBlockRoot(this.state.slot, player.index, 'eq'),
            parentRoot: headRoot,
            slot: this.state.slot,
            epoch: this.state.epoch,
            proposerIndex: player.index,
            arrivalTimeSec: 0.9,
            buildSource: 'local',
            executionValueGwei: 0n,
            peerDas: peerDasRes.status,
            isEquivocation: true,
          };
          onBlock(this.forkStore, eqBlock, this.state.validators);
        }

        const slashRes = slashValidator({
          state: this.state,
          slashedIndex: player.index,
          offense: action.offense,
          proposerIndex: whistleblowerIndex,
          whistleblowerIndex,
          simulatedCorrelatedPct: correlatedPct,
          applyCorrelationImmediately: this.mode === 'sandbox',
        });
        this.recordTraces(slashRes.traces);

        this.pushFeed({
          severity: 'CRITICAL',
          title: `SLASHED! [${action.offense}] — CORRELATED ${slashRes.record.correlatedSlashedRatioPct.toFixed(1)}%`,
          detail: `Initial 1/4096 penalty: -${formatGweiToEth(slashRes.record.initialPenaltyGwei, 5)} ETH | 3x Correlation penalty: -${formatGweiToEth(slashRes.record.correlationPenaltyGwei, 4)} ETH | Final withdrawable: ${formatGweiToEth(slashRes.record.finalBalanceGwei, 4)} ETH.`,
          deltaGwei: -(slashRes.record.initialPenaltyGwei + slashRes.record.correlationPenaltyGwei),
          traces: slashRes.traces,
        });

        this.outcome = this.computeOutcome('SLASHED', slashRes.record);
        break;
      }
    }
  }

  /**
   * Detect whether the current slot should pause and open the Interrupt Decision Terminal.
   */
  private detectSlotInterrupt(slot: number, epoch: number): InterruptPrompt | null {
    const player = this.getPrimaryPlayerValidator();
    if (player.slashed || !isActiveValidator(player, epoch)) return null;

    const slotOffset = slot % SLOTS_PER_EPOCH;
    const proposerIndex = this.state.proposerSchedule[slotOffset] ?? 0;

    // 1. Campaign-specific scripted teaching moments
    if (this.mode === 'campaign' && this.scenario) {
      if (this.scenario.id === 'scenario_02_four_second_cliff' && slot === 4 && !this.scenarioFlags.has('s2_fork')) {
        this.scenarioFlags.add('s2_fork');
        return this.buildLateBlockForkInterrupt(slot, epoch);
      }

      if (this.scenario.id === 'scenario_04_sync_committee' && slot === 4 && !this.scenarioFlags.has('s4_disk')) {
        this.scenarioFlags.add('s4_disk');
        this.infra.diskUsagePct = 97;
        return {
          id: `int-disk-${slot}`,
          kind: 'SYNC_DISK_ALERT',
          slot,
          epoch,
          title: 'CRITICAL DISK 97% DURING SYNC COMMITTEE',
          subtitle: 'NVMe storage will hit 100% in 2 slots — crash causes full-epoch outage!',
          briefing:
            'You are currently inside the 16-validator Sync Committee, where every signed slot pays a high bonus and every missed slot hurts immediately. Pruning disk now takes 2 slots offline, whereas letting disk hit 100% crashes your Execution Client for 6+ slots.',
          glossaryTerms: ['sync_committee', 'effective_balance', 'hysteresis'],
          choices: [
            {
              id: 'prune_now',
              label: 'PRUNE DISK NOW (2 SLOTS OFFLINE)',
              hotkey: '1',
              risk: 'MODERATE',
              description: 'Take a controlled 2-slot Sync Committee hit to reclaim 53% disk safely.',
              protocolHint: 'Planned 2-slot miss beats an uncontrolled full-epoch crash.',
              action: { type: 'RUN_MAINTENANCE', kind: 'PRUNE_DISK' },
            },
            {
              id: 'delay_prune',
              label: 'KEEP SIGNING & RISK DISK-FULL CRASH',
              hotkey: '2',
              risk: 'HIGH',
              description: 'Capture this slot sync bonus, risking an unscheduled NVMe halt soon.',
              protocolHint: 'If disk hits 100%, your node freezes for 6 consecutive slots.',
              action: { type: 'ATTEST_CANONICAL' },
            },
          ],
        };
      }

      if (this.scenario.id === 'scenario_05_backup_trap' && slot === 5 && !this.scenarioFlags.has('s5_freeze')) {
        this.scenarioFlags.add('s5_freeze');
        this.infra.primaryFrozen = true;
        return {
          id: `int-backup-${slot}`,
          kind: 'BACKUP_FAILOVER',
          slot,
          epoch,
          title: 'PRIMARY NODE FROZEN MID-EPOCH!',
          subtitle: 'Hot backup validator is on standby — choose your failover procedure carefully.',
          briefing:
            'Your primary beacon node hung after signing Slot 4 in Epoch 0. Your hot backup server has a copy of your validator signing keys. Firing it up immediately WITHOUT exporting/importing your Slashing Protection Database will make it sign a conflicting target in the same epoch!',
          glossaryTerms: ['slashing', 'slashing_protection_db', 'whistleblower'],
          choices: [
            {
              id: 'safe_failover',
              label: 'KILL PRIMARY + IMPORT slashing_protection.db (WAIT 2 SLOTS)',
              hotkey: '1',
              risk: 'SAFE',
              description: 'Verify primary is dead, import signing history, eat 1 tiny missed attestation (~0.0002 ETH).',
              protocolHint: 'Rule #1 of Ethereum staking: Missing a few slots costs pennies; double-signing slashes your stake!',
              action: { type: 'FAILOVER_BACKUP', importSlashingDb: true },
            },
            {
              id: 'unsafe_hot_backup',
              label: 'START HOT BACKUP IMMEDIATELY (SKIP PROTECTION DB)',
              hotkey: '2',
              risk: 'CRITICAL',
              description: 'Zero downtime attempt — signs immediately alongside primary history (DOUBLE VOTE RISK!).',
              protocolHint: 'Causes an instant Casper FFG Double Vote slashing event.',
              action: { type: 'FAILOVER_BACKUP', importSlashingDb: false },
            },
          ],
        };
      }

      if (this.scenario.id === 'scenario_06_supermajority_leak' && slot === 3 && !this.scenarioFlags.has('s6_bug')) {
        this.scenarioFlags.add('s6_bug');
        this.infra.clientBugActive = true;
        this.customPeerOfflineOverridePct = 42;
        return {
          id: `int-bug-${slot}`,
          kind: 'CLIENT_BUG_LEAK',
          slot,
          epoch,
          title: 'SUPERMAJORITY CLIENT BUG — 42% OF NETWORK OFFLINE!',
          subtitle: 'Prysm-Sim [58%] just suffered a critical consensus crash! Finality has halted.',
          briefing:
            'Because you are running Prysm-Sim, your node ALSO crashed! Only 58% of stake remains online (< 66.7% required for Casper FFG finality). After 4 unfinalized epochs, the quadratic Inactivity Leak will drain every offline validator until online weight exceeds 2/3. Switch to a minority client NOW to stay flat while the network heals!',
          glossaryTerms: ['inactivity_leak', 'casper_ffg', 'finality'],
          choices: [
            {
              id: 'switch_lighthouse',
              label: 'HOT-SWAP TO LIGHTHOUSE-SIM (MINORITY CLIENT)',
              hotkey: '1',
              risk: 'SAFE',
              description: '1-slot restart to recover online status and survive the Inactivity Leak untouched.',
              protocolHint: 'Online validators earn 0 ETH during a leak—no loss—while offline peers bleed quadratically.',
              action: { type: 'SWITCH_CLIENT', consensusClient: 'lighthouse' },
            },
            {
              id: 'switch_nimbus',
              label: 'HOT-SWAP TO NIMBUS-SIM (MINORITY CLIENT)',
              hotkey: '2',
              risk: 'SAFE',
              description: 'Switch to lightweight minority client and protect chain liveness.',
              protocolHint: 'Client diversity protects both your ETH and Ethereum finality.',
              action: { type: 'SWITCH_CLIENT', consensusClient: 'nimbus' },
            },
            {
              id: 'stay_prysm',
              label: 'STAY ON PRYSM-SIM & WAIT FOR PATCH (OFFLINE)',
              hotkey: '3',
              risk: 'CRITICAL',
              description: 'Remain offline with the 42% broken cohort and experience quadratic Inactivity Leak drain.',
              protocolHint: 'Your balance will plummet rapidly once 4 epochs pass without finality.',
              action: { type: 'SKIP_DUTY', reason: 'Supermajority client crash' },
            },
          ],
        };
      }

      if (this.scenario.id === 'scenario_07_pectra_compounding' && slot === 2 && !this.scenarioFlags.has('s7_pectra')) {
        this.scenarioFlags.add('s7_pectra');
        return {
          id: `int-pectra-${slot}`,
          kind: 'PECTRA_UPGRADE',
          slot,
          epoch,
          title: 'PECTRA (EIP-7251) FLEET CONSOLIDATION OPPORTUNITY',
          subtitle: 'You operate two legacy 0x01 validators (32 ETH each) + 4.00 ETH wallet reserve.',
          briefing:
            'Legacy 0x01 validators cap Effective Balance at 32 ETH and auto-sweep rewards. Upgrade VAL_000 to 0x02 compounding credentials, then open [STAKE/PECTRA] to consolidate VAL_001 into VAL_000 (64 ETH) and top up +1.5 ETH past the +1.25 ETH hysteresis buffer!',
          glossaryTerms: ['eip_7251', 'credentials_0x01_0x02', 'hysteresis', 'peerdas'],
          choices: [
            {
              id: 'upgrade_now',
              label: 'UPGRADE VAL_000 TO 0x02 COMPOUNDING NOW',
              hotkey: '1',
              risk: 'SAFE',
              description: 'Enables EIP-7251 compounding up to 2,048 ETH so you can consolidate VAL_001 next.',
              protocolHint: 'After upgrading, consolidate VAL_001 and deposit +1.5 ETH in the Pectra Ops drawer!',
              action: { type: 'UPGRADE_0X02', validatorIndex: 0 },
            },
            {
              id: 'skip_upgrade',
              label: 'KEEP LEGACY 0x01 FOR NOW (AUTO-SWEEP)',
              hotkey: '2',
              risk: 'MODERATE',
              description: 'Continue running separate 32 ETH validators (you can still upgrade anytime in Node Ops).',
              protocolHint: 'Excess rewards over 32 ETH will auto-sweep to your wallet.',
              action: { type: 'ATTEST_CANONICAL' },
            },
          ],
        };
      }

      if (
        this.scenario.id === 'scenario_08_peerdas_crisis' &&
        (slot === 4 || slot === 11) &&
        !this.scenarioFlags.has(`s8_das_${slot}`)
      ) {
        this.scenarioFlags.add(`s8_das_${slot}`);
        return this.buildPeerDasInterrupt(slot, epoch);
      }
    }

    // 2. Player Block Proposal Duty (Campaign, Endless, or Sandbox)
    if (proposerIndex === player.index) {
      return this.buildProposalInterrupt(slot, epoch);
    }

    // 3. Sandbox / Endless injected late-block or PeerDAS anomaly
    if (this.mode === 'sandbox' && this.sandboxConfig.missingPeerDasColumns >= 4 && slot % 4 === 0) {
      return this.buildPeerDasInterrupt(slot, epoch);
    }
    if (this.mode === 'sandbox' && this.sandboxConfig.maliciousLateProposer && slot % 5 === 2) {
      return this.buildLateBlockForkInterrupt(slot, epoch);
    }

    // 4. Endless random events
    if (this.mode === 'endless' && slot > 2) {
      if (this.infra.diskUsagePct >= 95 && !this.scenarioFlags.has(`endless_disk_${epoch}`)) {
        this.scenarioFlags.add(`endless_disk_${epoch}`);
        return {
          id: `int-endless-disk-${slot}`,
          kind: 'SYNC_DISK_ALERT',
          slot,
          epoch,
          title: `DISK ALERT (${this.infra.diskUsagePct}%) — PRUNE RECOMMENDED`,
          subtitle: 'Execution layer state growth is filling your NVMe SSD.',
          briefing:
            'Your Execution Client database has grown near capacity. Prune now for a controlled 2-slot restart, or push on and risk a 100% disk halt.',
          glossaryTerms: ['effective_balance', 'attestation'],
          choices: [
            {
              id: 'prune',
              label: 'PRUNE DISK (2 SLOTS OFFLINE)',
              hotkey: '1',
              risk: 'SAFE',
              description: 'Safely free disk space down to 44%.',
              protocolHint: 'Prevents an unscheduled crash.',
              action: { type: 'RUN_MAINTENANCE', kind: 'PRUNE_DISK' },
            },
            {
              id: 'ignore_disk',
              label: 'IGNORE FOR NOW',
              hotkey: '2',
              risk: 'HIGH',
              description: 'Keep attesting while disk approaches 100%.',
              protocolHint: 'Disk at 100% forces 6 slots offline.',
              action: { type: 'ATTEST_CANONICAL' },
            },
          ],
        };
      }
    }

    return null;
  }

  private buildProposalInterrupt(slot: number, epoch: number): InterruptPrompt {
    const isMevScenario = this.scenario?.id === 'scenario_03_mev_temptation';
    const mevRes = generateMevBidQuote({
      slot,
      seed: this.seed,
      volatilityBoost: isMevScenario,
      relayOutageActive: this.infra.relayOutageActive,
    });
    this.seed = mevRes.nextSeed;
    this.pendingMevQuote = mevRes.quote;
    const q = mevRes.quote;

    return {
      id: `int-prop-${slot}`,
      kind: isMevScenario ? 'MEV_OPPORTUNITY' : 'PROPOSAL_DUTY',
      slot,
      epoch,
      title: `BLOCK PROPOSAL DUTY // SLOT ${slot} [VOLATILITY: ${q.volatilityLabel}]`,
      subtitle: `You were selected to propose Slot ${slot}! Choose block source and timing.`,
      briefing: isMevScenario
        ? `On-chain arbitrage is spiking! Publishing immediately at 0.0s secures Proposer Boost (< 4.0s cliff). Holding 1.5s or 2.5s lets MEV builders bid higher, but risks late P2P propagation and being reorged out by the next slot's proposer!`
        : `You won the weighted lottery to propose Slot ${slot}. Publishing early (< 4.0s) earns Proposer Boost so attesting peers lock onto your block, paying both Consensus rewards and Execution-layer fees.`,
      glossaryTerms: ['proposer_boost', 'mev_boost', 'timing_game', 'reorg'],
      choices: [
        {
          id: 'prop_local_0s',
          label: `LOCAL BUILD @ 0.0s (+${formatGweiToEth(q.localValueGwei, 4)} ETH EL | SAFE)`,
          hotkey: '1',
          risk: 'SAFE',
          description: 'Build locally on your own Execution Client. Zero relay risk, censorship-resistant (+Protocol Health).',
          protocolHint: `~${q.orphanRiskAt0sPct}% orphan risk; guarantees Proposer Boost.`,
          action: { type: 'PROPOSE_BLOCK', timingDelaySec: 0.0, buildSource: 'local' },
        },
        {
          id: 'prop_mev_0s',
          label: `MEV-BOOST RELAY @ 0.0s (+${formatGweiToEth(q.mevRelayImmediateGwei, 4)} ETH EL)`,
          hotkey: '2',
          risk: 'SAFE',
          description: 'Accept immediate builder bid at 0.0s. Higher yield with minor relay outage risk.',
          protocolHint: `~${q.orphanRiskAt0sPct}% orphan risk, ${q.relayOutageRiskPct}% relay timeout risk.`,
          action: { type: 'PROPOSE_BLOCK', timingDelaySec: 0.0, buildSource: 'mev_boost' },
        },
        {
          id: 'prop_mev_15s',
          label: `TIMING GAME +1.5s (+${formatGweiToEth(q.mevTiming15sGwei, 4)} ETH EL | ${q.orphanRiskAt15sPct}% REORG RISK)`,
          hotkey: '3',
          risk: 'MODERATE',
          description: 'Hold proposal 1.5s for extra MEV orderflow. Still usually beats the 4.0s cliff if network is fast.',
          protocolHint: 'Moderate risk of losing Proposer Boost if P2P latency spikes.',
          action: { type: 'PROPOSE_BLOCK', timingDelaySec: 1.5, buildSource: 'mev_boost' },
        },
        {
          id: 'prop_mev_25s',
          label: `GREEDY TIMING GAME +2.5s (+${formatGweiToEth(q.mevTiming25sGwei, 4)} ETH EL | ${q.orphanRiskAt25sPct}% REORG RISK)`,
          hotkey: '4',
          risk: 'HIGH',
          description: 'Hold 2.5s for maximum MEV bid. High chance propagation crosses 4.0s -> 0 ETH if reorged!',
          protocolHint: 'Crossing 4.0s forfeits Proposer Boost and invites the next proposer to reorg you out.',
          action: { type: 'PROPOSE_BLOCK', timingDelaySec: 2.5, buildSource: 'mev_boost' },
        },
      ],
    };
  }

  private buildLateBlockForkInterrupt(slot: number, epoch: number): InterruptPrompt {
    const headRoot = getHead(this.forkStore);
    const lateProposer = this.state.validators.find((v) => !v.isPlayer)?.index ?? 1;
    const peerDasRes = evaluatePeerDasAvailability({
      slot,
      epoch,
      validatorIndex: 0,
      effectiveBalanceGwei: this.getPrimaryPlayerValidator().effectiveBalance,
      supernodeMode: this.infra.supernodeMode,
      blobCount: 4,
      withheldColumnCount: 0,
      bandwidthCapMbps: this.infra.bandwidthCapMbps,
      peerCount: this.infra.peerCount,
    });

    const lateBlock: BeaconBlock = {
      root: makeBlockRoot(slot, lateProposer, 'late'),
      parentRoot: headRoot,
      slot,
      epoch,
      proposerIndex: lateProposer,
      arrivalTimeSec: 4.4, // PAST the 4.0s cliff!
      buildSource: 'mev_boost',
      executionValueGwei: 42_000_000n,
      peerDas: peerDasRes.status,
    };

    const res = onBlock(this.forkStore, lateBlock, this.state.validators);
    this.recordTraces([res.trace]);
    this.pendingCompetingBlock = lateBlock;

    return {
      id: `int-late-${slot}`,
      kind: 'LATE_BLOCK_FORK',
      slot,
      epoch,
      title: `THE 4-SECOND CLIFF! LATE BLOCK DETECTED (4.40s)`,
      subtitle: `Block ${lateBlock.root} arrived AFTER the 4.00s deadline and LOST Proposer Boost!`,
      briefing: `At 4.00s, honest validators must cast their attestation. Block ${lateBlock.root} only showed up at 4.40s, receiving 0 ETH Proposer Boost in LMD-GHOST. Next slot's honest proposer will likely build directly on parent ${headRoot} and reorg this late block out!`,
      glossaryTerms: ['lmd_ghost', 'proposer_boost', 'reorg', 'attestation'],
      choices: [
        {
          id: 'attest_parent_4s',
          label: `ATTEST ON TIME @ 4.0s TO PARENT (${headRoot}) [HONEST SPEC]`,
          hotkey: '1',
          risk: 'SAFE',
          description: 'Follow honest attestation deadline: vote for the canonical parent block present at 4.0s.',
          protocolHint: 'Matches honest majority and positions you on the surviving branch after the 1-slot reorg!',
          action: { type: 'ATTEST_BRANCH', targetRoot: headRoot, waitSec: 4.0 },
        },
        {
          id: 'wait_late_block',
          label: `WAIT UNTIL 5.0s & ATTEST TO LATE BLOCK (${lateBlock.root})`,
          hotkey: '2',
          risk: 'HIGH',
          description: 'Delay your vote to follow the late block. If the next proposer reorgs it, you miss the Head reward!',
          protocolHint: 'Late blocks without Proposer Boost usually become orphaned forks.',
          action: { type: 'ATTEST_BRANCH', targetRoot: lateBlock.root, waitSec: 5.0 },
        },
      ],
    };
  }

  private buildPeerDasInterrupt(slot: number, epoch: number): InterruptPrompt {
    const player = this.getPrimaryPlayerValidator();
    const headRoot = getHead(this.forkStore);
    const badProposer =
      this.state.validators.find((v) => !v.isPlayer && v.cohort === 'adversarial')?.index ?? 2;

    const missingCols =
      this.mode === 'sandbox' ? Math.max(4, this.sandboxConfig.missingPeerDasColumns) : 14;
    const dasRes = evaluatePeerDasAvailability({
      slot,
      epoch,
      validatorIndex: player.index,
      effectiveBalanceGwei: player.effectiveBalance,
      supernodeMode: this.infra.supernodeMode,
      blobCount: 16,
      withheldColumnCount: missingCols,
      forceCustodyWithhold: true,
      bandwidthCapMbps: this.infra.bandwidthCapMbps,
      peerCount: this.infra.peerCount,
    });
    this.infra.bandwidthMbps = dasRes.estimatedBandwidthMbps;

    const badBlock: BeaconBlock = {
      root: makeBlockRoot(slot, badProposer, 'dasX'),
      parentRoot: headRoot,
      slot,
      epoch,
      proposerIndex: badProposer,
      arrivalTimeSec: 1.3,
      buildSource: 'mev_boost',
      executionValueGwei: 88_000_000n,
      peerDas: dasRes.status,
    };
    const obRes = onBlock(this.forkStore, badBlock, this.state.validators);
    this.recordTraces([dasRes.trace, obRes.trace]);
    this.pendingUnavailableBlock = badBlock;

    return {
      id: `int-peerdas-${slot}`,
      kind: 'PEERGAS_UNAVAILABLE',
      slot,
      epoch,
      title: `PEERDAS ALERT: DATA COLUMNS UNAVAILABLE!`,
      subtitle: `Block ${badBlock.root} carries 16 blobs, but ${dasRes.status.custodyMissing.length}/${dasRes.status.custodyRequired.length} of your required custody columns are MISSING!`,
      briefing: `Under Fusaka (EIP-7594 PeerDAS), blob data is split into 128 erasure-coded columns. Your node detected missing columns [${dasRes.status.custodyMissing.slice(0, 4).join(', ')}] — indicating a data withholding attack! Never attest to a block whose data is unavailable.`,
      glossaryTerms: ['peerdas', 'data_columns', 'lmd_ghost', 'attestation'],
      choices: [
        {
          id: 'reject_bad_block',
          label: `REJECT UNAVAILABLE BLOCK & ATTEST TO CANONICAL PARENT (${headRoot})`,
          hotkey: '1',
          risk: 'SAFE',
          description: 'Follow EIP-7594 honest fork-choice: ignore withheld block and vote for the last valid head.',
          protocolHint: 'Protects rollup data availability and earns +Protocol Health!',
          action: { type: 'ATTEST_BRANCH', targetRoot: headRoot, waitSec: 4.0 },
        },
        {
          id: 'blind_attest',
          label: `BLINDLY ATTEST TO WITHHELD BLOCK (${badBlock.root}) [DANGEROUS]`,
          hotkey: '2',
          risk: 'HIGH',
          description: 'Ignore PeerDAS warning and vote for the block anyway. Honest peers reject it, losing your Head vote & Health Score.',
          protocolHint: 'Violating Data Availability checks harms Ethereum security.',
          action: { type: 'ATTEST_BRANCH', targetRoot: badBlock.root, waitSec: 4.0 },
        },
      ],
    };
  }

  /**
   * Core slot resolution: executes block creation (player or peer), LMD-GHOST fork updates,
   * peer + player attestations, Sync Committee signing, epoch boundary transition, and win/loss check.
   */
  private resolveSlotWithAction(action: PlayerAction): void {
    const slot = this.state.slot;
    const epoch = this.state.epoch;
    const slotOffset = slot % SLOTS_PER_EPOCH;
    const proposerIndex = this.state.proposerSchedule[slotOffset] ?? 0;
    const player = this.getPrimaryPlayerValidator();

    const slotTraces: SpecTraceEntry[] = [];
    let slotHeadline = `SLOT ${String(slot).padStart(3, '0')} // EPOCH ${epoch}`;
    let slotDetail = '';
    let slotSeverity: EventFeedItem['severity'] = 'INFO';
    let slotDeltaGwei = 0n;

    // 0. Handle Backup Failover action from Scenario 5
    if (action.type === 'FAILOVER_BACKUP') {
      this.infra.primaryFrozen = false;
      if (action.importSlashingDb) {
        this.infra.maintenanceSlotsRemaining = 2;
        this.infra.maintenanceReason = 'Safe failover with slashing_protection.db';
        this.markObjective('safe_failover');
        this.pushFeed({
          severity: 'SUCCESS',
          title: 'SAFE FAILOVER COMPLETED (slashing_protection.db IMPORTED)',
          detail:
            'Primary halted & signing history imported! Waiting 2 slots to avoid any conflicting signature. Zero slashing risk.',
          traces: [],
        });
      } else {
        // Hot backup double-votes immediately!
        const wb = this.state.validators.find((v) => !v.isPlayer)?.index ?? 1;
        const slashRes = slashValidator({
          state: this.state,
          slashedIndex: player.index,
          offense: 'DOUBLE_VOTE',
          proposerIndex: wb,
          whistleblowerIndex: wb,
          simulatedCorrelatedPct: 2,
          applyCorrelationImmediately: true,
        });
        this.recordTraces(slashRes.traces);
        this.pushFeed({
          severity: 'CRITICAL',
          title: 'HOT BACKUP DOUBLE-SIGNED! VALIDATOR SLASHED!',
          detail:
            'Your hot backup lacked slashing_protection.db and signed a conflicting Epoch 0 attestation! Whistleblower immediately submitted slashing proof.',
          deltaGwei: -(slashRes.record.initialPenaltyGwei + slashRes.record.correlationPenaltyGwei),
          traces: slashRes.traces,
        });
        this.outcome = this.computeOutcome('SLASHED', slashRes.record);
        return;
      }
    }

    // 1. Update peer online statuses (Scenario 6 bug, Sandbox offline %, or normal uptime)
    this.updatePeerOnlineStatuses(slot);

    // 2. Maintenance / Disk / Bug check for player availability this slot
    let playerOnlineThisSlot =
      !player.slashed &&
      isActiveValidator(player, epoch) &&
      !this.infra.primaryFrozen &&
      !this.infra.clientBugActive &&
      action.type !== 'SKIP_DUTY';

    if (this.infra.maintenanceSlotsRemaining > 0) {
      playerOnlineThisSlot = false;
      this.infra.maintenanceSlotsRemaining -= 1;
      if (this.infra.maintenanceSlotsRemaining === 0) {
        this.infra.maintenanceReason = null;
      }
    }

    // Gradual disk growth in Scenario 4 & Endless
    if (this.scenario?.id === 'scenario_04_sync_committee' || this.mode === 'endless') {
      if (slot % 3 === 0) {
        this.infra.diskUsagePct = Math.min(100, this.infra.diskUsagePct + 1);
      }
      if (this.infra.diskUsagePct >= 100) {
        playerOnlineThisSlot = false;
        this.infra.maintenanceSlotsRemaining = 5;
        this.infra.maintenanceReason = 'DISK 100% FULL — Emergency recovery';
        this.infra.diskUsagePct = 55;
        slotSeverity = 'CRITICAL';
        slotDetail += 'DISK HIT 100% — Emergency crash (5 slots offline)! ';
      }
    }

    for (const pv of this.getPlayerValidators()) {
      pv.online = playerOnlineThisSlot && !pv.slashed && isActiveValidator(pv, epoch);
    }

    // 3. Determine block proposed in this slot
    const parentHeadRoot = getHead(this.forkStore);
    let slotBlock: BeaconBlock | null = null;
    let reorgOccurred = false;

    if (this.pendingCompetingBlock && this.pendingCompetingBlock.slot === slot) {
      slotBlock = this.pendingCompetingBlock;
      this.pendingCompetingBlock = null;
      this.markObjective('handle_fork');
    } else if (this.pendingUnavailableBlock && this.pendingUnavailableBlock.slot === slot) {
      slotBlock = this.pendingUnavailableBlock;
      this.pendingUnavailableBlock = null;
    } else if (action.type === 'PROPOSE_BLOCK' && proposerIndex === player.index) {
      const quote =
        this.pendingMevQuote ??
        generateMevBidQuote({ slot, seed: this.seed }).quote;
      this.pendingMevQuote = null;

      const evalRes = evaluateProposalBuild({
        slot,
        epoch,
        timingDelaySec: action.timingDelaySec,
        buildSource: action.buildSource,
        quote,
        networkLatencyMs: this.mode === 'sandbox' ? this.sandboxConfig.networkLatencyMs : 350,
        relayOutageActive: this.infra.relayOutageActive,
        seed: this.seed,
      });
      this.seed = evalRes.nextSeed;
      slotTraces.push(evalRes.trace);

      const dasRes = evaluatePeerDasAvailability({
        slot,
        epoch,
        validatorIndex: player.index,
        effectiveBalanceGwei: player.effectiveBalance,
        supernodeMode: this.infra.supernodeMode,
        blobCount: 6,
        withheldColumnCount: 0,
        bandwidthCapMbps: this.infra.bandwidthCapMbps,
        peerCount: this.infra.peerCount,
      });
      this.infra.bandwidthMbps = dasRes.estimatedBandwidthMbps;

      slotBlock = {
        root: makeBlockRoot(slot, player.index, 'you'),
        parentRoot: parentHeadRoot,
        slot,
        epoch,
        proposerIndex: player.index,
        arrivalTimeSec: evalRes.arrivalTimeSec,
        buildSource: evalRes.relayFailedFallbackLocal ? 'local' : action.buildSource,
        executionValueGwei: evalRes.executionValueGwei,
        peerDas: dasRes.status,
      };

      const obRes = onBlock(this.forkStore, slotBlock, this.state.validators);
      slotTraces.push(obRes.trace);

      if (slotBlock.buildSource === 'local') {
        this.state.healthMetrics.localBlocksBuilt += 1;
      } else {
        this.state.healthMetrics.mevBlocksBuilt += 1;
      }

      if (obRes.grantedBoost) {
        this.markObjective('propose_first');
        this.markObjective('propose_mev');
        slotSeverity = 'SUCCESS';
        slotHeadline = `PROPOSED BLOCK ${slotBlock.root} (${slotBlock.arrivalTimeSec.toFixed(2)}s)`;
        slotDetail = `Secured Proposer Boost & +${formatGweiToEth(slotBlock.executionValueGwei, 4)} ETH EL fees! `;
        slotDeltaGwei += slotBlock.executionValueGwei;
      } else {
        slotSeverity = 'WARNING';
        slotHeadline = `LATE PROPOSAL ${slotBlock.root} (${slotBlock.arrivalTimeSec.toFixed(2)}s >= 4.0s!)`;
        slotDetail = `Missed Proposer Boost! Vulnerable to 1-slot reorg by next proposer. `;
      }

      // Record in slashing protection DB
      const dbEntry = this.infra.slashingProtectionDb.get(player.index);
      if (dbEntry) dbEntry.signedProposalSlots.push(slot);
    } else {
      // Peer proposes block (if peer proposer is online)
      const peerProposer = this.state.validators[proposerIndex];
      if (peerProposer && peerProposer.online && !peerProposer.slashed) {
        // Check if previous slot had a late block (arrival >= 4.0s) so this honest proposer reorgs it!
        const currentHeadNode = this.forkStore.nodes.get(parentHeadRoot);
        let chosenParent = parentHeadRoot;
        if (
          currentHeadNode &&
          currentHeadNode.slot === slot - 1 &&
          currentHeadNode.arrivalTimeSec >= ATTESTATION_DEADLINE_SECONDS &&
          currentHeadNode.parentRoot
        ) {
          // Honest proposer builds on parent of late block -> genuine 1-slot reorg!
          chosenParent = currentHeadNode.parentRoot;
          reorgOccurred = true;
        }

        const rProp = nextDeterministicRandom(this.seed + slot * 17);
        this.seed = rProp.nextSeed;
        const arrivalTimeSec =
          peerProposer.cohort === 'delayed'
            ? 4.25
            : Math.round((0.8 + rProp.value * 1.4) * 100) / 100;

        const dasRes = evaluatePeerDasAvailability({
          slot,
          epoch,
          validatorIndex: player.index,
          effectiveBalanceGwei: player.effectiveBalance,
          supernodeMode: this.infra.supernodeMode,
          blobCount: this.scenario?.id === 'scenario_08_peerdas_crisis' ? 14 : 6,
          withheldColumnCount:
            this.mode === 'sandbox' ? this.sandboxConfig.missingPeerDasColumns : 0,
          bandwidthCapMbps: this.infra.bandwidthCapMbps,
          peerCount: this.infra.peerCount,
        });
        this.infra.bandwidthMbps = dasRes.estimatedBandwidthMbps;

        slotBlock = {
          root: makeBlockRoot(slot, peerProposer.index, reorgOccurred ? 'reorg' : 'b'),
          parentRoot: chosenParent,
          slot,
          epoch,
          proposerIndex: peerProposer.index,
          arrivalTimeSec,
          buildSource: rProp.value > 0.35 ? 'mev_boost' : 'local',
          executionValueGwei: 24_000_000n,
          peerDas: dasRes.status,
        };

        const obRes = onBlock(this.forkStore, slotBlock, this.state.validators);
        slotTraces.push(obRes.trace);

        if (reorgOccurred) {
          slotSeverity = 'WARNING';
          slotHeadline = `1-SLOT REORG AT SLOT ${slot}! (${slotBlock.root} OVERTOOK LATE BLOCK)`;
          slotDetail = `Timely proposer (${arrivalTimeSec.toFixed(2)}s) built on ${chosenParent} with Proposer Boost, orphaning Slot ${slot - 1}'s late block! `;
        }
      } else {
        slotHeadline = `MISSED BLOCK SLOT ${slot} (PROPOSER VAL_${proposerIndex} OFFLINE)`;
        slotSeverity = 'WARNING';
      }
    }

    // 4. Generate Attestations (Honest peers + Player)
    const canonicalHeadBeforeAtt = getHead(this.forkStore);
    const attestations: Attestation[] = [];

    // Determine player's chosen head root
    let playerVoteRoot = canonicalHeadBeforeAtt;
    if (action.type === 'ATTEST_BRANCH') {
      playerVoteRoot = action.targetRoot;
      if (slotBlock && !slotBlock.peerDas.isDataAvailable) {
        if (action.targetRoot !== slotBlock.root) {
          this.state.healthMetrics.invalidBlocksRejected += 1;
          this.markObjective('reject_unavailable');
          slotSeverity = 'SUCCESS';
          slotDetail += `Rejected PeerDAS-unavailable block ${slotBlock.root}! `;
        } else {
          this.state.healthMetrics.invalidBlocksAttested += 1;
          slotSeverity = 'CRITICAL';
          slotDetail += `WARNING: Attested to Data-Unavailable block ${slotBlock.root}! `;
        }
      }
    }

    for (const v of this.state.validators) {
      if (!isActiveValidator(v, epoch) || v.slashed || !v.online) continue;

      let voteRoot = canonicalHeadBeforeAtt;
      let broadcastTimeSec = 4.0;

      if (v.isPlayer) {
        voteRoot = playerVoteRoot;
        broadcastTimeSec =
          action.type === 'ATTEST_BRANCH' || action.type === 'ATTEST_CANONICAL'
            ? action.waitSec ?? 4.0
            : 4.0;
        this.state.healthMetrics.timelyAttestations += 1;

        const dbEntry = this.infra.slashingProtectionDb.get(v.index);
        if (dbEntry) {
          dbEntry.signedAttestations.push({
            sourceEpoch: this.state.currentJustifiedCheckpoint.epoch,
            targetEpoch: epoch,
            targetRoot: voteRoot,
          });
        }
      } else if (slotBlock && !slotBlock.peerDas.isDataAvailable) {
        // Honest peers vote for canonical parent (ignoring unavailable block)
        voteRoot = canonicalHeadBeforeAtt;
      }

      const att: Attestation = {
        slot,
        epoch,
        validatorIndex: v.index,
        beaconBlockRoot: voteRoot,
        source: { ...this.state.currentJustifiedCheckpoint },
        target: { epoch, root: voteRoot },
        inclusionDelay: broadcastTimeSec <= 4.0 ? 1 : 2,
        broadcastTimeSec,
      };
      attestations.push(att);
      onAttestation(this.forkStore, att);
    }

    if (!playerOnlineThisSlot && !player.slashed) {
      this.state.healthMetrics.missedAttestations += 1;
    }

    // Recompute LMD-GHOST weights after attestations
    const canonicalHeadAfterAtt = recomputeWeights(this.forkStore, this.state.validators);

    // 5. Process block & Sync Committee inside BeaconState
    const syncSigners = this.state.syncCommitteeIndices.filter((idx) => {
      const v = this.state.validators[idx];
      return v && v.online && !v.slashed && isActiveValidator(v, epoch);
    });

    if (slotBlock && slotBlock.peerDas.isDataAvailable) {
      const isCanonical = slotBlock.root === canonicalHeadAfterAtt;
      slotBlock.isOrphaned = !isCanonical;
      const pbTraces = processBlock({
        state: this.state,
        block: slotBlock,
        attestations,
        canonicalHeadRoot: canonicalHeadAfterAtt,
        syncCommitteeSignerIndices: syncSigners,
        isCanonicalBlock: isCanonical,
      });
      slotTraces.push(...pbTraces);
      for (const t of pbTraces) {
        slotDeltaGwei += t.deltaGwei;
      }
    } else if (attestations.length > 0) {
      // Even on a skipped/unavailable block, attestations from earlier/canonical slots still land in next available block
      // Keep epoch participation accurate for attestations targeting canonical head
      const syntheticAnchor: BeaconBlock = {
        root: canonicalHeadAfterAtt,
        parentRoot: parentHeadRoot,
        slot,
        epoch,
        proposerIndex: 0,
        arrivalTimeSec: 0,
        buildSource: 'local',
        executionValueGwei: 0n,
        peerDas: {
          totalColumns: 128,
          availableColumns: Array.from({ length: 128 }, (_, i) => i),
          missingColumns: [],
          custodyRequired: [0, 1, 2, 3],
          custodyAvailable: [0, 1, 2, 3],
          custodyMissing: [],
          sampledColumns: [],
          isDataAvailable: true,
          bandwidthSaturated: false,
          blobCount: 0,
        },
      };
      const pbTraces = processBlock({
        state: this.state,
        block: syntheticAnchor,
        attestations: attestations.filter((a) => a.beaconBlockRoot === canonicalHeadAfterAtt),
        canonicalHeadRoot: canonicalHeadAfterAtt,
        syncCommitteeSignerIndices: syncSigners,
        isCanonicalBlock: false,
      });
      slotTraces.push(...pbTraces);
    }

    // 6. Advance to slot + 1 (triggers processEpoch at epoch boundaries!)
    const prevFinalizedEpoch = this.state.finalizedCheckpoint.epoch;
    const prevLeakState = this.state.inInactivityLeak;
    const nextEpochForced = this.getForcedProposersForEpoch(epoch + 1);
    const forceSync = this.scenario?.id === 'scenario_04_sync_committee';

    const advRes = processSlots(
      this.state,
      slot + 1,
      this.seed,
      nextEpochForced,
      forceSync
    );
    this.seed = advRes.nextSeed;
    slotTraces.push(...advRes.traces);

    // Sync forkStore checkpoints with BeaconState checkpoints
    this.forkStore.justifiedCheckpoint = { ...this.state.currentJustifiedCheckpoint };
    this.forkStore.finalizedCheckpoint = { ...this.state.finalizedCheckpoint };
    recomputeWeights(this.forkStore, this.state.validators);

    if (advRes.epochTransitioned) {
      let epochPlayerDelta = 0n;
      for (const t of advRes.traces) {
        epochPlayerDelta += t.deltaGwei;
      }
      slotDeltaGwei += epochPlayerDelta;

      if (this.state.finalizedCheckpoint.epoch > prevFinalizedEpoch) {
        this.markObjective('reach_finality');
        if (this.leakTriggeredInScenario && !this.state.inInactivityLeak) {
          this.markObjective('restore_finality');
        }
      }
      if (this.state.inInactivityLeak) {
        this.leakTriggeredInScenario = true;
        if (playerOnlineThisSlot) {
          this.markObjective('enter_leak');
        }
      }

      const epochBanner = this.state.inInactivityLeak
        ? `EPOCH ${epoch} SETTLED [INACTIVITY LEAK — GAP ${this.state.epochsSinceFinality}]`
        : this.state.finalizedCheckpoint.epoch > prevFinalizedEpoch
        ? `EPOCH ${epoch} SETTLED -> FINALIZED E${this.state.finalizedCheckpoint.epoch}!`
        : `EPOCH ${epoch} SETTLED (JUSTIFIED E${this.state.currentJustifiedCheckpoint.epoch})`;

      this.pushFeed({
        severity: this.state.inInactivityLeak
          ? 'WARNING'
          : !prevLeakState && this.state.finalizedCheckpoint.epoch > prevFinalizedEpoch
          ? 'SUCCESS'
          : 'INFO',
        title: epochBanner,
        detail: `Net player epoch delta: ${formatSignedGweiToEth(epochPlayerDelta)} | Balance: ${formatGweiToEth(player.balance, 6)} ETH (EB: ${formatGweiToEth(player.effectiveBalance, 0)} ETH).`,
        deltaGwei: epochPlayerDelta,
        traces: advRes.traces,
      });
    }

    // Record slot feed entry (keep feed concise & informative)
    if (
      slotDetail ||
      slotSeverity !== 'INFO' ||
      slotTraces.length > 0 ||
      slot % 2 === 1
    ) {
      this.pushFeed({
        severity: slotSeverity,
        title: slotHeadline,
        detail:
          slotDetail ||
          (playerOnlineThisSlot
            ? `Attested to canonical head ${canonicalHeadAfterAtt} (${attestations.length}/${this.state.validators.length} validators online).`
            : `Validator offline (${this.infra.maintenanceReason ?? 'duty skipped'}).`),
        deltaGwei: slotDeltaGwei !== 0n ? slotDeltaGwei : undefined,
        traces: slotTraces,
      });
    }

    this.recordTraces(slotTraces);
    this.turnCount += 1;

    // 7. Evaluate Scenario completion / failure
    this.evaluateCampaignProgress();
  }

  private updatePeerOnlineStatuses(slot: number): void {
    let targetOfflinePct = 0;
    if (this.mode === 'sandbox') {
      targetOfflinePct = this.sandboxConfig.offlinePeerPct;
    } else if (this.customPeerOfflineOverridePct !== null) {
      targetOfflinePct = this.customPeerOfflineOverridePct;
    }

    const nonPlayer = this.state.validators.filter((v) => !v.isPlayer);
    const offlineTargetCount = Math.round((nonPlayer.length * targetOfflinePct) / 100);

    let offlineAssigned = 0;
    for (const v of nonPlayer) {
      if (v.slashed || v.exitEpoch <= this.state.epoch) {
        v.online = false;
        continue;
      }
      if (
        this.scenario?.id === 'scenario_06_supermajority_leak' &&
        this.customPeerOfflineOverridePct !== null
      ) {
        // Specifically knock the supermajority_buggy cohort offline
        v.online = v.cohort !== 'supermajority_buggy';
      } else if (offlineTargetCount > 0) {
        v.online = offlineAssigned >= offlineTargetCount;
        if (!v.online) offlineAssigned++;
      } else {
        // Minor realistic jitter (~2% occasional single-slot miss)
        const r = nextDeterministicRandom(this.seed + slot * 7 + v.index * 13);
        v.online = r.value > 0.015;
      }
    }
  }

  private evaluateCampaignProgress(): void {
    const player = this.getPrimaryPlayerValidator();
    if (player.slashed) {
      this.outcome = this.computeOutcome('SLASHED', player.slashingEvent);
      return;
    }

    if (this.mode !== 'campaign' || !this.scenario) {
      this.outcome = this.computeOutcome('RUNNING');
      return;
    }

    // Check Scenario 6 dynamic completion as soon as finality recovers after leak
    if (this.scenario.id === 'scenario_06_supermajority_leak') {
      const allObj = this.objectives.every((o) => o.completed);
      if (allObj) {
        this.outcome = this.computeOutcome('VICTORY');
        return;
      }
      if (this.state.epoch >= this.scenario.targetEpochs + 4) {
        this.outcome = this.computeOutcome(
          this.objectives.some((o) => o.id === 'switch_minority' && o.completed)
            ? 'VICTORY'
            : 'FAILED'
        );
        return;
      }
      this.outcome = this.computeOutcome('RUNNING');
      return;
    }

    // Standard campaign completion at targetEpochs
    if (this.state.epoch >= this.scenario.targetEpochs) {
      this.markObjective('complete_epochs');
      if (this.scenario.id === 'scenario_05_backup_trap' && this.state.healthMetrics.slashingEvents === 0) {
        this.markObjective('safe_failover');
      }

      const criticalFailed =
        (this.scenario.id === 'scenario_08_peerdas_crisis' &&
          this.state.healthMetrics.invalidBlocksAttested > 0 &&
          this.state.healthMetrics.invalidBlocksRejected === 0) ||
        (this.scenario.id === 'scenario_07_pectra_compounding' &&
          !this.objectives.some((o) => o.id === 'upgrade_0x02' && o.completed));

      this.outcome = this.computeOutcome(criticalFailed ? 'FAILED' : 'VICTORY');
      return;
    }

    this.outcome = this.computeOutcome('RUNNING');
  }

  public getTotalPlayerBalanceAndWallet(): bigint {
    const staked = this.getPlayerValidators().reduce((acc, v) => acc + v.balance, 0n);
    return staked + this.state.playerWalletGwei;
  }

  public computeHealthScore(): number {
    const m = this.state.healthMetrics;
    let score = 78;

    // Client diversity bonus / penalty
    if (!CONSENSUS_CLIENTS[this.infra.consensusClient].isSupermajority) {
      score += 10;
    } else {
      score -= 18;
    }

    // Local block building vs pure MEV-Boost
    score += Math.min(8, m.localBlocksBuilt * 4);
    // Supernode PeerDAS contribution
    if (this.infra.supernodeMode) score += 6;
    // Rejecting data-unavailable blocks
    score += Math.min(10, m.invalidBlocksRejected * 10);
    score -= m.invalidBlocksAttested * 22;
    // Attestation uptime
    const totalAtt = m.timelyAttestations + m.missedAttestations;
    if (totalAtt > 0) {
      const uptimeRatio = m.timelyAttestations / totalAtt;
      score += Math.round((uptimeRatio - 0.85) * 40);
    }
    // Slashing obliterates health score
    if (m.slashingEvents > 0) {
      score -= 60;
    }

    return Math.max(0, Math.min(100, score));
  }

  public computeAprBps(): number {
    const netYield = this.getTotalPlayerBalanceAndWallet() - this.initialTotalPlayerStakeGwei;
    const elapsedEpochs = Math.max(1, this.state.slot / SLOTS_PER_EPOCH);
    if (this.initialTotalPlayerStakeGwei <= 0n) return 0;

    // Scale minimal-epoch yield to realistic annualized basis points (100 bps = 1.00% APR)
    const yieldBpsPerEpoch =
      Number((netYield * 10_000n) / this.initialTotalPlayerStakeGwei) / elapsedEpochs;
    // Scale relative to mainnet epochs/year (capped for clean display on huge MEV jackpots)
    const aprBps = Math.round(yieldBpsPerEpoch * (MAINNET_EPOCHS_PER_YEAR / 64));
    return Math.max(-10_000, Math.min(50_000, aprBps));
  }

  private computeOutcome(
    status: SimulationOutcome['status'],
    slashingRecord?: SimulationOutcome['slashingRecord']
  ): SimulationOutcome {
    const netYieldGwei =
      this.getTotalPlayerBalanceAndWallet() - this.initialTotalPlayerStakeGwei;
    const aprBps = this.computeAprBps();
    const healthScore = this.computeHealthScore();

    if (status === 'SLASHED') {
      return {
        status: 'SLASHED',
        headline: `VALIDATOR SLASHED — ${slashingRecord?.offense ?? 'EQUIVOCATION'}`,
        summary: `Protocol slashing proof executed! Initial Electra 1/4096 penalty plus 3x correlated penalty (${slashingRecord?.correlatedSlashedRatioPct.toFixed(1) ?? '0'}% network slashed) permanently exited your validator.`,
        decidingRule:
          'Casper FFG / Beacon Chain Slashing Conditions (EIP-7251 1/4096 initial + 3x proportional correlation penalty)',
        epochsCompleted: this.state.epoch,
        netYieldGwei,
        aprBps,
        healthScore,
        slashingRecord,
      };
    }

    if (status === 'VICTORY') {
      return {
        status: 'VICTORY',
        headline: `MISSION ${this.scenario?.number ?? ''} COMPLETE // ${this.scenario?.title ?? 'SUCCESS'}`,
        summary:
          this.scenario?.learningGoal ??
          'You operated your Ethereum validator safely while upholding consensus security.',
        decidingRule: `Completed ${this.state.epoch} epochs with Protocol Health ${healthScore}/100 and Net Yield ${formatSignedGweiToEth(netYieldGwei)}.`,
        epochsCompleted: this.state.epoch,
        netYieldGwei,
        aprBps,
        healthScore,
        unlockedBadge: this.scenario
          ? { code: this.scenario.badgeCode, title: this.scenario.badgeTitle }
          : undefined,
      };
    }

    if (status === 'FAILED') {
      return {
        status: 'FAILED',
        headline: `MISSION FAILED // ${this.scenario?.title ?? 'OBJECTIVE MISSED'}`,
        summary:
          'Core protocol safety objectives were missed. Inspect the Spec Trace entries below and retry!',
        decidingRule: 'Protocol safety / Pectra / PeerDAS mission requirements not fulfilled.',
        epochsCompleted: this.state.epoch,
        netYieldGwei,
        aprBps,
        healthScore,
      };
    }

    return {
      status: 'RUNNING',
      headline: 'ACTIVE CONSENSUS DUTY',
      summary: 'Validator node operational.',
      decidingRule: '',
      epochsCompleted: this.state.epoch,
      netYieldGwei,
      aprBps,
      healthScore,
    };
  }

  private pushFeed(item: Omit<EventFeedItem, 'id' | 'slot' | 'epoch' | 'timestampLabel'>): void {
    const slot = this.state.slot;
    const epoch = this.state.epoch;
    const entry: EventFeedItem = {
      id: `evt-${slot}-${this.eventFeed.length}-${this.turnCount}`,
      slot,
      epoch,
      timestampLabel: `E${String(epoch).padStart(2, '0')}:S${String(slot).padStart(3, '0')}`,
      ...item,
    };
    this.eventFeed = [entry, ...this.eventFeed].slice(0, 120);
  }

  private recordTraces(traces: SpecTraceEntry[]): void {
    if (traces.length === 0) return;
    this.allTraces = [...traces.slice().reverse(), ...this.allTraces].slice(0, 250);
  }

  public getCustodySummary(): { required: number; supernode: boolean } {
    const p = this.getPrimaryPlayerValidator();
    return {
      required: getRequiredCustodyCount(p.effectiveBalance, this.infra.supernodeMode),
      supernode: this.infra.supernodeMode,
    };
  }

  public getSnapshot(): SimulatorSnapshot {
    return {
      mode: this.mode,
      scenario: this.scenario,
      objectives: this.objectives.map((o) => ({ ...o })),
      state: this.state,
      forkStore: this.forkStore,
      infra: this.infra,
      sandboxConfig: { ...this.sandboxConfig },
      pendingInterrupt: this.pendingInterrupt,
      eventFeed: [...this.eventFeed],
      allTraces: [...this.allTraces],
      outcome: { ...this.outcome },
      seed: this.seed,
      turnCount: this.turnCount,
      selectedPlayerValidatorIndex: this.selectedPlayerValidatorIndex,
    };
  }
}
