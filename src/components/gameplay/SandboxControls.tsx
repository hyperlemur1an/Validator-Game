'use client';

import React from 'react';
import {
  formatGweiToEth,
  type PlayerAction,
  type SandboxConfig,
  type SimulatorSnapshot,
} from '@/engine';
import { TermTooltip } from '../learning/TermTooltip';

interface SandboxControlsProps {
  snapshot: SimulatorSnapshot;
  slashingPreview: {
    effectiveBalanceGwei: bigint;
    initialPenaltyGwei: bigint;
    correlationPenaltyGwei: bigint;
    whistleblowerRewardGwei: bigint;
    finalWithdrawableGwei: bigint;
    wipeoutPct: number;
  };
  onUpdateConfig: (patch: Partial<SandboxConfig>) => void;
  onAction: (action: PlayerAction) => void;
  onFastForwardExit: () => void;
  onResetSandbox: () => void;
  onOpenManual: (termId: string) => void;
}

export function SandboxControls({
  snapshot,
  slashingPreview,
  onUpdateConfig,
  onAction,
  onFastForwardExit,
  onResetSandbox,
  onOpenManual,
}: SandboxControlsProps) {
  const { sandboxConfig, state } = snapshot;
  const player = state.validators[snapshot.selectedPlayerValidatorIndex] ?? state.validators[0];

  return (
    <section className="terminal-panel border-crt-amber/80 p-3.5 space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-crt-border pb-2">
        <div>
          <h2 className="font-bold text-crt-amber amber-glow tracking-wider">
            &gt; ATTACK &amp; SLASHING LAB [ZERO GUARDRAILS SANDBOX]
          </h2>
          <p className="text-[11px] text-crt-bodyDim">
            Inject equivocations, scale correlated slashing from 1% to 35%, or sabotage PeerDAS &amp; network latency live.
          </p>
        </div>
        <button
          id="btn-sandbox-reset"
          type="button"
          onClick={onResetSandbox}
          className="terminal-btn px-2.5 py-1 text-[11px]"
        >
          [RESET SANDBOX]
        </button>
      </div>

      {/* Live Correlated Slashing Calculator & Slider (1% - 35%) */}
      <div className="border border-crt-red/70 bg-crt-red/5 p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-bold text-crt-red">
            <TermTooltip term="correlation_penalty" onOpenManual={onOpenManual}>
              CORRELATED SLASHING SLIDER
            </TermTooltip>{' '}
            (% OF NETWORK SLASHED IN SAME WINDOW)
          </div>
          <span
            id="sandbox-correlation-readout"
            className="px-2 py-0.5 border border-crt-red bg-crt-canvas text-crt-red font-bold"
          >
            {sandboxConfig.correlatedSlashingPct}% SLASHED -&gt;{' '}
            {slashingPreview.wipeoutPct.toFixed(1)}% EB WIPEOUT
          </span>
        </div>

        <input
          id="slider-correlated-slashing"
          type="range"
          min={1}
          max={35}
          step={1}
          value={sandboxConfig.correlatedSlashingPct}
          onChange={(e) =>
            onUpdateConfig({ correlatedSlashingPct: Number(e.target.value) })
          }
          className="w-full accent-[#FF3333]"
        />

        {/* Live Pectra 1/4096 vs 3x Correlation Readout */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
          <div className="border border-crt-border bg-crt-canvas p-2">
            <div className="text-[9px] text-crt-bodyDim">
              PECTRA INITIAL (1/4096)
            </div>
            <div className="font-bold text-crt-amber">
              -{formatGweiToEth(slashingPreview.initialPenaltyGwei, 5)} ETH
            </div>
          </div>
          <div className="border border-crt-border bg-crt-canvas p-2">
            <div className="text-[9px] text-crt-bodyDim">
              3x CORRELATION BURN
            </div>
            <div className="font-bold text-crt-red">
              -{formatGweiToEth(slashingPreview.correlationPenaltyGwei, 4)} ETH
            </div>
          </div>
          <div className="border border-crt-border bg-crt-canvas p-2">
            <div className="text-[9px] text-crt-bodyDim">
              WHISTLEBLOWER BOUNTY
            </div>
            <div className="font-bold text-crt-cyan">
              +{formatGweiToEth(slashingPreview.whistleblowerRewardGwei, 5)} ETH
            </div>
          </div>
          <div className="border border-crt-border bg-crt-canvas p-2">
            <div className="text-[9px] text-crt-bodyDim">
              FINAL WITHDRAWABLE
            </div>
            <div className="font-bold text-crt-phosphor">
              {formatGweiToEth(slashingPreview.finalWithdrawableGwei, 4)} ETH
            </div>
          </div>
        </div>

        {/* Direct Equivocation Injection Buttons */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            id="btn-trigger-double-proposal"
            type="button"
            disabled={player.slashed}
            onClick={() =>
              onAction({
                type: 'TRIGGER_EQUIVOCATION',
                offense: 'DOUBLE_PROPOSAL',
                correlatedPct: sandboxConfig.correlatedSlashingPct,
              })
            }
            className="terminal-btn-danger px-2.5 py-1.5 text-[11px] font-bold"
          >
            [⚡ DOUBLE PROPOSAL]
          </button>
          <button
            id="btn-trigger-double-vote"
            type="button"
            disabled={player.slashed}
            onClick={() =>
              onAction({
                type: 'TRIGGER_EQUIVOCATION',
                offense: 'DOUBLE_VOTE',
                correlatedPct: sandboxConfig.correlatedSlashingPct,
              })
            }
            className="terminal-btn-danger px-2.5 py-1.5 text-[11px] font-bold"
          >
            [⚡ DOUBLE VOTE]
          </button>
          <button
            id="btn-trigger-surround-vote"
            type="button"
            disabled={player.slashed}
            onClick={() =>
              onAction({
                type: 'TRIGGER_EQUIVOCATION',
                offense: 'SURROUND_VOTE',
                correlatedPct: sandboxConfig.correlatedSlashingPct,
              })
            }
            className="terminal-btn-danger px-2.5 py-1.5 text-[11px] font-bold"
          >
            [⚡ SURROUND VOTE]
          </button>
          <button
            id="btn-fast-forward-exit"
            type="button"
            onClick={onFastForwardExit}
            className="terminal-btn-amber px-2.5 py-1.5 text-[11px] font-bold ml-auto"
          >
            [&gt;&gt; FAST-FORWARD EXIT QUEUE]
          </button>
        </div>
      </div>

      {/* Network & Protocol Condition Injectors */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <div className="border border-crt-border bg-crt-canvas p-2.5 space-y-1">
          <div className="flex justify-between text-[11px]">
            <TermTooltip term="inactivity_leak" onOpenManual={onOpenManual}>
              OFFLINE PEERS %
            </TermTooltip>
            <span className="font-bold text-crt-phosphor">
              {sandboxConfig.offlinePeerPct}%
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={60}
            step={5}
            value={sandboxConfig.offlinePeerPct}
            onChange={(e) =>
              onUpdateConfig({ offlinePeerPct: Number(e.target.value) })
            }
            className="w-full accent-[#00FF41]"
          />
          <div className="text-[10px] text-crt-bodyDim">
            &gt;33% halts finality &amp; triggers Leak
          </div>
        </div>

        <div className="border border-crt-border bg-crt-canvas p-2.5 space-y-1">
          <div className="flex justify-between text-[11px]">
            <span className="text-crt-bodyDim">NETWORK LATENCY</span>
            <span className="font-bold text-crt-phosphor">
              {sandboxConfig.networkLatencyMs} ms
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={4000}
            step={100}
            value={sandboxConfig.networkLatencyMs}
            onChange={(e) =>
              onUpdateConfig({ networkLatencyMs: Number(e.target.value) })
            }
            className="w-full accent-[#00FF41]"
          />
          <div className="text-[10px] text-crt-bodyDim">
            High latency pushes proposals past 4.0s
          </div>
        </div>

        <div className="border border-crt-border bg-crt-canvas p-2.5 space-y-1">
          <div className="flex justify-between text-[11px]">
            <TermTooltip term="data_columns" onOpenManual={onOpenManual}>
              MISSING PEERDAS COLS
            </TermTooltip>
            <span className="font-bold text-crt-phosphor">
              {sandboxConfig.missingPeerDasColumns} / 128
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={64}
            step={2}
            value={sandboxConfig.missingPeerDasColumns}
            onChange={(e) =>
              onUpdateConfig({ missingPeerDasColumns: Number(e.target.value) })
            }
            className="w-full accent-[#FFB000]"
          />
          <div className="flex items-center justify-between text-[10px] pt-0.5">
            <label className="flex items-center gap-1.5 cursor-pointer text-crt-body">
              <input
                type="checkbox"
                checked={sandboxConfig.maliciousLateProposer}
                onChange={(e) =>
                  onUpdateConfig({ maliciousLateProposer: e.target.checked })
                }
                className="accent-[#00FF41]"
              />
              <span>Inject Late Proposers</span>
            </label>
          </div>
        </div>
      </div>
    </section>
  );
}
