'use client';

import React from 'react';
import {
  CONSENSUS_CLIENTS,
  EFFECTIVE_BALANCE_INCREMENT,
  EXECUTION_CLIENTS,
  FAR_FUTURE_EPOCH,
  formatGweiToEth,
  formatSignedGweiToEth,
  getRequiredCustodyCount,
  HYSTERESIS_DOWNWARD_THRESHOLD,
  HYSTERESIS_UPWARD_THRESHOLD,
  SLOTS_PER_EPOCH,
  type SimulatorSnapshot,
} from '@/engine';
import { TermTooltip } from '../learning/TermTooltip';

interface ValidatorStatusPaneProps {
  snapshot: SimulatorSnapshot;
  onSelectValidator: (index: number) => void;
  onOpenOpsTab: (tab: 'client' | 'pectra' | 'maintenance') => void;
  onOpenManual: (termId: string) => void;
}

export function ValidatorStatusPane({
  snapshot,
  onSelectValidator,
  onOpenOpsTab,
  onOpenManual,
}: ValidatorStatusPaneProps) {
  const { state, infra, objectives, outcome, mode, selectedPlayerValidatorIndex } =
    snapshot;

  const playerValidators = state.validators.filter((v) => v.isPlayer);
  const v =
    state.validators[selectedPlayerValidatorIndex] ??
    playerValidators[0] ??
    state.validators[0];

  const inSyncCommittee = state.syncCommitteeIndices.includes(v.index);
  const statusLabel = v.slashed
    ? 'SLASHED'
    : v.exitEpoch <= state.epoch
    ? 'EXITED'
    : v.exitEpoch !== FAR_FUTURE_EPOCH
    ? 'EXITING'
    : !v.online
    ? 'OFFLINE'
    : inSyncCommittee
    ? 'SYNC_CMTE'
    : 'ACTIVE';

  const statusColor =
    statusLabel === 'SLASHED'
      ? 'text-crt-red border-crt-red bg-crt-red/15'
      : statusLabel === 'OFFLINE' || statusLabel === 'EXITING'
      ? 'text-crt-amber border-crt-amber bg-crt-amber/15'
      : statusLabel === 'SYNC_CMTE'
      ? 'text-crt-cyan border-crt-cyan bg-crt-cyan/15'
      : 'text-crt-phosphor border-crt-phosphor bg-crt-phosphor/15';

  // Hysteresis bar geometry: range is [EB - 0.5 ETH, EB + 1.5 ETH] = 2.0 ETH window
  const downTriggerGwei =
    v.effectiveBalance > HYSTERESIS_DOWNWARD_THRESHOLD
      ? v.effectiveBalance - HYSTERESIS_DOWNWARD_THRESHOLD
      : 0n;
  const upTriggerGwei = v.effectiveBalance + HYSTERESIS_UPWARD_THRESHOLD;
  const windowMin =
    v.effectiveBalance > 500_000_000n ? v.effectiveBalance - 500_000_000n : 0n;
  const windowSpan = 2_000_000_000n; // 2.0 ETH visual span
  const rawPosPct =
    Number(((v.balance - windowMin) * 1000n) / windowSpan) / 10;
  const markerPct = Math.max(2, Math.min(98, rawPosPct));
  // Down trigger at 0.25 ETH above windowMin -> 12.5%; Up trigger at 1.75 ETH above windowMin -> 87.5%

  // Next proposal duty in current epoch
  const currentOffset = state.slot % SLOTS_PER_EPOCH;
  const nextProposalOffset = state.proposerSchedule.findIndex(
    (idx, off) => idx === v.index && off >= currentOffset
  );

  // Latest block PeerDAS evaluation
  const recentBlocks = Array.from(state.blocks.values()).sort(
    (a, b) => b.slot - a.slot
  );
  const latestBlock = recentBlocks[0];
  const requiredCustody = getRequiredCustodyCount(
    v.effectiveBalance,
    infra.supernodeMode
  );
  const custodyOk =
    !latestBlock || latestBlock.peerDas.isDataAvailable;
  const custodyAvailCount = latestBlock
    ? latestBlock.peerDas.custodyAvailable.length
    : requiredCustody;

  const clientMeta = CONSENSUS_CLIENTS[infra.consensusClient];
  const execMeta = EXECUTION_CLIENTS[infra.executionClient];

  return (
    <aside className="terminal-panel flex flex-col h-full overflow-y-auto text-xs">
      <div className="terminal-panel-header px-3 py-2 flex items-center justify-between">
        <span className="font-bold text-crt-phosphor tracking-wider">
          &gt; VALIDATOR_TELEMETRY
        </span>
        <span className={`px-1.5 py-0.5 border text-[10px] font-bold ${statusColor}`}>
          {statusLabel}
        </span>
      </div>

      <div className="p-3 space-y-3">
        {/* Fleet Selector if >1 player validator */}
        {playerValidators.length > 1 && (
          <div className="space-y-1">
            <div className="text-[10px] text-crt-bodyDim">
              ACTIVE FLEET ({playerValidators.length} VALIDATORS)
            </div>
            <div className="flex flex-wrap gap-1">
              {playerValidators.map((pv) => (
                <button
                  key={pv.index}
                  type="button"
                  onClick={() => onSelectValidator(pv.index)}
                  className={`px-2 py-0.5 text-[11px] ${
                    pv.index === v.index ? 'terminal-btn-primary' : 'terminal-btn'
                  }`}
                >
                  VAL_{String(pv.index).padStart(3, '0')} ({formatGweiToEth(pv.effectiveBalance, 0)}E)
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Balance & Effective Balance + Hysteresis Visualizer */}
        <div className="border border-crt-border bg-crt-canvas p-2.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] text-crt-bodyDim">
              ACTUAL BALANCE (<TermTooltip term="gwei" onOpenManual={onOpenManual}>GWEI</TermTooltip>)
            </span>
            <span className="text-[10px] text-crt-cyan">
              <TermTooltip term="credentials_0x01_0x02" onOpenManual={onOpenManual}>
                CRED: {v.withdrawalCredentials}
              </TermTooltip>
            </span>
          </div>
          <div className="text-lg font-bold text-crt-phosphor phosphor-text tracking-tight">
            {formatGweiToEth(v.balance, 6)} ETH
          </div>

          <div className="flex items-center justify-between text-[11px] pt-1 border-t border-crt-border/60">
            <TermTooltip term="effective_balance" onOpenManual={onOpenManual}>
              EFFECTIVE BALANCE
            </TermTooltip>
            <span className="font-bold text-crt-phosphor">
              {formatGweiToEth(v.effectiveBalance, 0)} ETH
            </span>
          </div>

          {/* Hysteresis Bar */}
          <div className="space-y-1 pt-1">
            <div className="flex items-center justify-between text-[10px]">
              <TermTooltip term="hysteresis" onOpenManual={onOpenManual}>
                HYSTERESIS BUFFER
              </TermTooltip>
              <span className="text-crt-bodyDim">
                -{formatGweiToEth(HYSTERESIS_DOWNWARD_THRESHOLD, 2)} / +
                {formatGweiToEth(HYSTERESIS_UPWARD_THRESHOLD, 2)} ETH
              </span>
            </div>
            <div className="relative h-3 bg-crt-panel border border-crt-border">
              {/* Downward drop zone */}
              <div
                className="absolute inset-y-0 left-0 bg-crt-red/25 border-r border-crt-red"
                style={{ width: '12.5%' }}
                title={`Drop trigger: ${formatGweiToEth(downTriggerGwei, 2)} ETH`}
              />
              {/* Upward bump zone */}
              <div
                className="absolute inset-y-0 right-0 bg-crt-phosphor/20 border-l border-crt-phosphor"
                style={{ width: '12.5%' }}
                title={`Upgrade trigger: ${formatGweiToEth(upTriggerGwei, 2)} ETH`}
              />
              {/* Current balance marker */}
              <div
                className="absolute top-0 bottom-0 w-1 bg-crt-cyan shadow-cyan"
                style={{ left: `calc(${markerPct}% - 2px)` }}
              />
            </div>
            <div className="flex justify-between text-[9px] text-crt-bodyDim">
              <span>DROP &lt;{formatGweiToEth(downTriggerGwei, 2)}</span>
              <span>EB {Number(v.effectiveBalance / EFFECTIVE_BALANCE_INCREMENT)}</span>
              <span>UP &gt;{formatGweiToEth(upTriggerGwei, 2)}</span>
            </div>
          </div>

          {/* Wallet Reserve & Net Yield */}
          <div className="grid grid-cols-2 gap-1.5 pt-1.5 border-t border-crt-border/60 text-[11px]">
            <div>
              <div className="text-[9px] text-crt-bodyDim">EXEC WALLET</div>
              <div className="font-bold text-crt-body">
                {formatGweiToEth(state.playerWalletGwei, 4)} ETH
              </div>
            </div>
            <div className="text-right">
              <div className="text-[9px] text-crt-bodyDim">NET SESSION YIELD</div>
              <div
                className={`font-bold ${
                  outcome.netYieldGwei >= 0n ? 'text-crt-phosphor' : 'text-crt-red'
                }`}
              >
                {formatSignedGweiToEth(outcome.netYieldGwei, 4)}
              </div>
            </div>
          </div>
        </div>

        {/* Duty & Protocol Health Gauge */}
        <div className="grid grid-cols-2 gap-2">
          <div className="border border-crt-border bg-crt-canvas p-2">
            <div className="text-[9px] text-crt-bodyDim">NEXT PROPOSAL</div>
            <div className="font-bold text-crt-phosphor mt-0.5">
              {nextProposalOffset >= 0
                ? `SLOT ${state.epoch * SLOTS_PER_EPOCH + nextProposalOffset}`
                : 'ATTEST DUTY'}
            </div>
            <div className="text-[10px] text-crt-bodyDim mt-0.5">
              {inSyncCommittee ? (
                <TermTooltip term="sync_committee" onOpenManual={onOpenManual}>
                  IN SYNC CMTE ★
                </TermTooltip>
              ) : (
                <TermTooltip term="source_target_head" onOpenManual={onOpenManual}>
                  SRC/TGT/HEAD
                </TermTooltip>
              )}
            </div>
          </div>

          <div className="border border-crt-border bg-crt-canvas p-2">
            <div className="text-[9px] text-crt-bodyDim">PROTOCOL HEALTH</div>
            <div
              className={`text-sm font-bold mt-0.5 ${
                outcome.healthScore >= 80
                  ? 'text-crt-phosphor'
                  : outcome.healthScore >= 55
                  ? 'text-crt-amber'
                  : 'text-crt-red'
              }`}
            >
              {outcome.healthScore}/100
            </div>
            <div className="text-[10px] text-crt-bodyDim mt-0.5">
              APR: {(outcome.aprBps / 100).toFixed(2)}%
            </div>
          </div>
        </div>

        {/* Infrastructure & PeerDAS Monitors */}
        <div className="border border-crt-border bg-crt-canvas p-2.5 space-y-2">
          <div className="text-[10px] font-bold text-crt-phosphor tracking-wider">
            &gt; NODE_INFRASTRUCTURE
          </div>

          {/* Client Pair */}
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <TermTooltip term="client_diversity" onOpenManual={onOpenManual}>
              CLIENT PAIR
            </TermTooltip>
            <span
              className={`font-bold text-right ${
                clientMeta.isSupermajority ? 'text-crt-amber' : 'text-crt-phosphor'
              }`}
            >
              {clientMeta.id.toUpperCase()} / {execMeta.id.toUpperCase()}
              {clientMeta.isSupermajority ? ' [58%!]' : ''}
            </span>
          </div>

          {/* Disk Usage */}
          <div className="space-y-0.5">
            <div className="flex justify-between text-[11px]">
              <span className="text-crt-bodyDim">NVMe DISK</span>
              <span
                className={
                  infra.diskUsagePct >= 95
                    ? 'text-crt-red font-bold animate-crt-blink'
                    : infra.diskUsagePct >= 85
                    ? 'text-crt-amber font-bold'
                    : 'text-crt-phosphor'
                }
              >
                {infra.diskUsagePct}%
              </span>
            </div>
            <div className="h-1.5 bg-crt-panel border border-crt-border overflow-hidden">
              <div
                className={`h-full ${
                  infra.diskUsagePct >= 95
                    ? 'bg-crt-red'
                    : infra.diskUsagePct >= 85
                    ? 'bg-crt-amber'
                    : 'bg-crt-phosphor'
                }`}
                style={{ width: `${infra.diskUsagePct}%` }}
              />
            </div>
          </div>

          {/* PeerDAS Custody Monitor */}
          <div className="flex items-center justify-between gap-2 text-[11px] pt-1 border-t border-crt-border/50">
            <TermTooltip term="peerdas" onOpenManual={onOpenManual}>
              PEERDAS CUSTODY
            </TermTooltip>
            <span
              className={`font-bold ${
                custodyOk
                  ? 'text-crt-phosphor'
                  : 'text-crt-red animate-crt-blink'
              }`}
            >
              {custodyOk
                ? `${custodyAvailCount}/${requiredCustody} COLS OK`
                : `UNAVAILABLE!`}
            </span>
          </div>

          <div className="flex items-center justify-between gap-2 text-[10px] text-crt-bodyDim">
            <span>PEERS: {infra.peerCount}</span>
            <span>
              BW: {infra.bandwidthMbps}/{infra.bandwidthCapMbps} Mbps
            </span>
          </div>

          {/* Slashing Protection DB */}
          <div className="flex items-center justify-between gap-2 text-[11px] pt-1 border-t border-crt-border/50">
            <TermTooltip term="slashing_protection_db" onOpenManual={onOpenManual}>
              SLASHING_PROT_DB
            </TermTooltip>
            <span
              className={`font-bold ${
                infra.slashingProtectionEnabled
                  ? 'text-crt-phosphor'
                  : 'text-crt-red animate-crt-blink'
              }`}
            >
              {infra.slashingProtectionEnabled ? 'ARMED' : 'DISARMED!'}
            </span>
          </div>

          {/* Quick Node Ops Triggers */}
          <div className="grid grid-cols-3 gap-1 pt-1.5">
            <button
              id="btn-ops-client"
              type="button"
              onClick={() => onOpenOpsTab('client')}
              className="terminal-btn py-1 text-[10px] font-bold"
            >
              [CLIENT]
            </button>
            <button
              id="btn-ops-pectra"
              type="button"
              onClick={() => onOpenOpsTab('pectra')}
              className="terminal-btn py-1 text-[10px] font-bold text-crt-cyan"
            >
              [PECTRA]
            </button>
            <button
              id="btn-ops-maint"
              type="button"
              onClick={() => onOpenOpsTab('maintenance')}
              className="terminal-btn py-1 text-[10px] font-bold"
            >
              [MAINT]
            </button>
          </div>
        </div>

        {/* Campaign Objectives Checklist */}
        {mode === 'campaign' && objectives.length > 0 && (
          <div className="border border-crt-border bg-crt-canvas p-2.5 space-y-1.5">
            <div className="text-[10px] font-bold text-crt-phosphor tracking-wider">
              &gt; MISSION_OBJECTIVES
            </div>
            <ul className="space-y-1">
              {objectives.map((obj) => (
                <li
                  key={obj.id}
                  className={`text-[11px] flex items-start gap-1.5 ${
                    obj.completed ? 'text-crt-phosphor' : 'text-crt-bodyDim'
                  }`}
                >
                  <span className="shrink-0 font-bold">
                    {obj.completed ? '[✓]' : '[ ]'}
                  </span>
                  <span className={obj.completed ? 'line-through opacity-80' : ''}>
                    {obj.label}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </aside>
  );
}
