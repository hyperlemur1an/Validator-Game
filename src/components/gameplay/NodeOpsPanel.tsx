'use client';

import React, { useState } from 'react';
import {
  CONSENSUS_CLIENTS,
  EXECUTION_CLIENTS,
  FAR_FUTURE_EPOCH,
  formatGweiToEth,
  GWEI_PER_ETH,
  type ConsensusClientId,
  type ExecutionClientId,
  type PlayerAction,
  type SimulatorSnapshot,
} from '@/engine';
import { TermTooltip } from '../learning/TermTooltip';
import { FleetManager } from './FleetManager';

interface NodeOpsPanelProps {
  isOpen: boolean;
  initialTab: 'client' | 'pectra' | 'maintenance';
  snapshot: SimulatorSnapshot;
  onAction: (action: PlayerAction) => void;
  onSelectValidator: (index: number) => void;
  onClose: () => void;
  onOpenManual: (termId: string) => void;
}

export function NodeOpsPanel({
  isOpen,
  initialTab,
  snapshot,
  onAction,
  onSelectValidator,
  onClose,
  onOpenManual,
}: NodeOpsPanelProps) {
  const [tab, setTab] = useState<'client' | 'pectra' | 'maintenance'>(initialTab);
  const [depositEth, setDepositEth] = useState('1.5');
  const [withdrawEth, setWithdrawEth] = useState('1.0');

  React.useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  if (!isOpen) return null;

  const { state, infra, selectedPlayerValidatorIndex } = snapshot;
  const playerValidators = state.validators.filter((v) => v.isPlayer);
  const v =
    state.validators[selectedPlayerValidatorIndex] ??
    playerValidators[0] ??
    state.validators[0];

  const parseEthToGwei = (val: string): bigint => {
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 0) return 0n;
    return BigInt(Math.round(n * 1_000_000)) * 1_000n;
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Node Operations & Pectra Staking Control"
      className="fixed inset-0 z-[70] bg-black/80 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[86vh] terminal-panel border-crt-phosphor shadow-phosphor flex flex-col overflow-hidden text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="terminal-panel-header px-4 py-2.5 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-crt-phosphor phosphor-text">
              &gt; NODE_OPS // CLIENT DIVERSITY, MAINTENANCE &amp; PECTRA STAKING
            </h2>
            <p className="text-[11px] text-crt-bodyDim">
              Manage live validator infrastructure, EIP-7251 compounding, EIP-7002 exits, and PeerDAS custody
            </p>
          </div>
          <button
            id="btn-close-ops"
            type="button"
            onClick={onClose}
            className="terminal-btn px-2.5 py-1 text-xs"
          >
            [ESC] CLOSE
          </button>
        </div>

        {/* Tabs */}
        <div className="px-4 py-2 border-b border-crt-border bg-crt-canvas flex flex-wrap gap-1.5">
          {(
            [
              { id: 'client', label: '[1] CLIENT DIVERSITY PAIR' },
              { id: 'pectra', label: '[2] STAKING & PECTRA (EIP-7251/7002)' },
              { id: 'maintenance', label: '[3] MAINTENANCE & PEERDAS' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3 py-1 font-bold ${
                tab === t.id ? 'terminal-btn-primary' : 'terminal-btn'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-crt-panel">
          {tab === 'client' && (
            <div className="space-y-4">
              <div className="border border-crt-border bg-crt-canvas p-3">
                <div className="font-bold text-crt-phosphor mb-1">
                  CONSENSUS CLIENT (1-SLOT RESTART ON SWAP) —{' '}
                  <TermTooltip term="client_diversity" onOpenManual={onOpenManual}>
                    WHY DIVERSITY MATTERS
                  </TermTooltip>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2">
                  {(Object.keys(CONSENSUS_CLIENTS) as ConsensusClientId[]).map((cid) => {
                    const meta = CONSENSUS_CLIENTS[cid];
                    const active = infra.consensusClient === cid;
                    return (
                      <button
                        key={cid}
                        type="button"
                        onClick={() =>
                          onAction({ type: 'SWITCH_CLIENT', consensusClient: cid })
                        }
                        className={`text-left p-2.5 border transition-colors ${
                          active
                            ? 'border-crt-phosphor bg-crt-phosphor/15'
                            : meta.isSupermajority
                            ? 'border-crt-amber/60 bg-crt-panel hover:border-crt-amber'
                            : 'border-crt-border bg-crt-panel hover:border-crt-phosphor'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span
                            className={`font-bold ${
                              meta.isSupermajority
                                ? 'text-crt-amber'
                                : 'text-crt-phosphor'
                            }`}
                          >
                            {meta.name}
                          </span>
                          {active && (
                            <span className="text-[10px] text-crt-cyan font-bold">
                              [ACTIVE]
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-crt-bodyDim mt-1">
                          {meta.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="border border-crt-border bg-crt-canvas p-3">
                <div className="font-bold text-crt-phosphor mb-2">
                  EXECUTION CLIENT PAIR
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(Object.keys(EXECUTION_CLIENTS) as ExecutionClientId[]).map((eid) => {
                    const meta = EXECUTION_CLIENTS[eid];
                    const active = infra.executionClient === eid;
                    return (
                      <button
                        key={eid}
                        type="button"
                        onClick={() =>
                          onAction({
                            type: 'SWITCH_CLIENT',
                            consensusClient: infra.consensusClient,
                            executionClient: eid,
                          })
                        }
                        className={`text-left p-2.5 border ${
                          active
                            ? 'border-crt-phosphor bg-crt-phosphor/15'
                            : 'border-crt-border bg-crt-panel hover:border-crt-phosphor'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-crt-phosphor">
                            {meta.name}
                          </span>
                          <span className="text-[10px] text-crt-bodyDim">
                            {meta.sharePct}%
                          </span>
                        </div>
                        <p className="text-[10px] text-crt-bodyDim mt-1">
                          {meta.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {tab === 'pectra' && (
            <div className="space-y-4">
              {/* Fleet Manager & Consolidation */}
              <FleetManager
                snapshot={snapshot}
                onSelectValidator={onSelectValidator}
                onAction={onAction}
                onOpenManual={onOpenManual}
              />

              {/* Selected Validator Pectra Controls */}
              <div className="border border-crt-border bg-crt-canvas p-3 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-crt-border pb-2">
                  <div>
                    <span className="font-bold text-crt-phosphor">
                      SELECTED: {v.label}
                    </span>{' '}
                    <span className="text-crt-bodyDim">
                      (BAL: {formatGweiToEth(v.balance, 4)} ETH | EB:{' '}
                      {formatGweiToEth(v.effectiveBalance, 0)} ETH | CRED:{' '}
                      {v.withdrawalCredentials})
                    </span>
                  </div>
                  <span className="text-crt-cyan font-bold">
                    WALLET RESERVE: {formatGweiToEth(state.playerWalletGwei, 4)} ETH
                  </span>
                </div>

                {/* 0x01 -> 0x02 Upgrade */}
                <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 border border-crt-border bg-crt-panel">
                  <div>
                    <div className="font-bold text-crt-phosphor">
                      <TermTooltip
                        term="credentials_0x01_0x02"
                        onOpenManual={onOpenManual}
                      >
                        UPGRADE CREDENTIALS 0x01 -&gt; 0x02
                      </TermTooltip>{' '}
                      (<TermTooltip term="eip_7251" onOpenManual={onOpenManual}>EIP-7251</TermTooltip>)
                    </div>
                    <p className="text-[11px] text-crt-bodyDim">
                      Enables automatic compounding up to 2,048 ETH and allows consolidating other validators into this key.
                    </p>
                  </div>
                  <button
                    id="btn-upgrade-0x02"
                    type="button"
                    disabled={v.withdrawalCredentials === '0x02' || v.slashed}
                    onClick={() =>
                      onAction({ type: 'UPGRADE_0X02', validatorIndex: v.index })
                    }
                    className="terminal-btn-primary px-3 py-1.5 font-bold shrink-0"
                  >
                    {v.withdrawalCredentials === '0x02'
                      ? '[✓ 0x02 ACTIVE]'
                      : '[UPGRADE TO 0x02]'}
                  </button>
                </div>

                {/* Top-Up Deposit & EIP-7002 Partial Withdrawal */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-2.5 border border-crt-border bg-crt-panel space-y-2">
                    <div className="font-bold text-crt-phosphor">
                      TOP-UP STAKE DEPOSIT (EIP-6110)
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        step="0.25"
                        min="0.25"
                        value={depositEth}
                        onChange={(e) => setDepositEth(e.target.value)}
                        className="w-24 bg-crt-canvas border border-crt-border px-2 py-1 text-crt-phosphor"
                      />
                      <span className="text-crt-bodyDim">ETH</span>
                      <button
                        type="button"
                        disabled={
                          v.slashed ||
                          parseEthToGwei(depositEth) <= 0n ||
                          parseEthToGwei(depositEth) > state.playerWalletGwei
                        }
                        onClick={() =>
                          onAction({
                            type: 'TOP_UP_DEPOSIT',
                            validatorIndex: v.index,
                            amountGwei: parseEthToGwei(depositEth),
                          })
                        }
                        className="terminal-btn-primary px-2.5 py-1 font-bold ml-auto"
                      >
                        [DEPOSIT]
                      </button>
                    </div>
                    <div className="text-[10px] text-crt-bodyDim">
                      Tip: Depositing +1.5 ETH crosses the +1.25 ETH{' '}
                      <TermTooltip term="hysteresis" onOpenManual={onOpenManual}>
                        hysteresis
                      </TermTooltip>{' '}
                      threshold!
                    </div>
                  </div>

                  <div className="p-2.5 border border-crt-border bg-crt-panel space-y-2">
                    <div className="font-bold text-crt-phosphor">
                      <TermTooltip term="eip_7002" onOpenManual={onOpenManual}>
                        PARTIAL WITHDRAWAL (EIP-7002)
                      </TermTooltip>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        step="0.5"
                        min="0.25"
                        value={withdrawEth}
                        onChange={(e) => setWithdrawEth(e.target.value)}
                        className="w-24 bg-crt-canvas border border-crt-border px-2 py-1 text-crt-phosphor"
                      />
                      <span className="text-crt-bodyDim">ETH</span>
                      <button
                        type="button"
                        disabled={
                          v.slashed || v.balance <= 32n * GWEI_PER_ETH
                        }
                        onClick={() =>
                          onAction({
                            type: 'PARTIAL_WITHDRAWAL',
                            validatorIndex: v.index,
                            amountGwei: parseEthToGwei(withdrawEth),
                          })
                        }
                        className="terminal-btn px-2.5 py-1 font-bold ml-auto"
                      >
                        [WITHDRAW]
                      </button>
                    </div>
                    <div className="text-[10px] text-crt-bodyDim">
                      Pulls excess above 32 ETH straight to wallet without exiting.
                    </div>
                  </div>
                </div>

                {/* EIP-7002 Voluntary Exit */}
                <div className="flex items-center justify-between gap-2 p-2.5 border border-crt-amber/50 bg-crt-amber/5">
                  <div>
                    <div className="font-bold text-crt-amber">
                      VOLUNTARY VALIDATOR EXIT (EIP-7002)
                    </div>
                    <p className="text-[11px] text-crt-bodyDim">
                      Cleanly retire {v.label} and withdraw full stake after exit queue without slashing.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={v.slashed || v.exitEpoch !== FAR_FUTURE_EPOCH}
                    onClick={() =>
                      onAction({ type: 'VOLUNTARY_EXIT', validatorIndex: v.index })
                    }
                    className="terminal-btn-amber px-3 py-1 font-bold shrink-0"
                  >
                    {v.exitEpoch !== FAR_FUTURE_EPOCH ? '[EXITING]' : '[TRIGGER EXIT]'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === 'maintenance' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="border border-crt-border bg-crt-canvas p-3 space-y-2">
                  <div className="font-bold text-crt-phosphor">
                    NVMe DISK PRUNING ({infra.diskUsagePct}% USED)
                  </div>
                  <p className="text-[11px] text-crt-bodyDim">
                    Reclaims storage down to 44% and prevents 100% disk crashes. Takes 2 slots offline.
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      onAction({ type: 'RUN_MAINTENANCE', kind: 'PRUNE_DISK' })
                    }
                    className="terminal-btn-primary px-3 py-1.5 font-bold"
                  >
                    [PRUNE DISK (2 SLOTS)]
                  </button>
                </div>

                <div className="border border-crt-border bg-crt-canvas p-3 space-y-2">
                  <div className="font-bold text-crt-phosphor">
                    CLIENT GRACEFUL RESTART
                  </div>
                  <p className="text-[11px] text-crt-bodyDim">
                    Clears memory leaks or hung consensus peers. Takes 1 slot offline.
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      onAction({ type: 'RUN_MAINTENANCE', kind: 'RESTART_CLIENT' })
                    }
                    className="terminal-btn px-3 py-1.5 font-bold"
                  >
                    [RESTART NODE (1 SLOT)]
                  </button>
                </div>
              </div>

              {/* PeerDAS Supernode & Bandwidth Cap */}
              <div className="border border-crt-border bg-crt-canvas p-3 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-crt-cyan">
                      <TermTooltip term="supernode" onOpenManual={onOpenManual}>
                        FUSAKA PEERDAS SUPERNODE (128/128 COLUMNS)
                      </TermTooltip>
                    </div>
                    <p className="text-[11px] text-crt-bodyDim">
                      Custody all 128 EIP-7594 data columns to maximize Protocol Health (+6 pts). Requires higher bandwidth cap!
                    </p>
                  </div>
                  <button
                    id="btn-toggle-supernode"
                    type="button"
                    onClick={() => onAction({ type: 'TOGGLE_SUPERNODE' })}
                    className={`px-3 py-1.5 font-bold ${
                      infra.supernodeMode ? 'terminal-btn-primary' : 'terminal-btn'
                    }`}
                  >
                    [SUPERNODE: {infra.supernodeMode ? 'ON (128)' : 'OFF'}]
                  </button>
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-crt-bodyDim">
                      LOCAL P2P BANDWIDTH CAP (CURRENT LOAD: {infra.bandwidthMbps} Mbps)
                    </span>
                    <span className="text-crt-phosphor font-bold">
                      {infra.bandwidthCapMbps} Mbps
                    </span>
                  </div>
                  <input
                    type="range"
                    min={15}
                    max={400}
                    step={5}
                    value={infra.bandwidthCapMbps}
                    onChange={(e) =>
                      onAction({
                        type: 'SET_BANDWIDTH_CAP',
                        capMbps: Number(e.target.value),
                      })
                    }
                    className="w-full accent-[#00FF41]"
                  />
                </div>
              </div>

              {/* Slashing Protection Database Toggle */}
              <div className="border border-crt-border bg-crt-canvas p-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-crt-phosphor">
                    <TermTooltip
                      term="slashing_protection_db"
                      onOpenManual={onOpenManual}
                    >
                      SLASHING PROTECTION DATABASE (slashing_protection.db)
                    </TermTooltip>
                  </div>
                  <p className="text-[11px] text-crt-bodyDim">
                    Records every signed slot and epoch locally to stop accidental double-signing during failover.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onAction({ type: 'TOGGLE_SLASHING_PROTECTION' })}
                  className={`px-3 py-1.5 font-bold ${
                    infra.slashingProtectionEnabled
                      ? 'terminal-btn-primary'
                      : 'terminal-btn-danger'
                  }`}
                >
                  {infra.slashingProtectionEnabled ? '[ARMED]' : '[DISARMED!]'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
