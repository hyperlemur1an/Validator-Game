'use client';

import React, { useState } from 'react';
import {
  formatGweiToEth,
  formatSignedGweiToEth,
  type SimulationOutcome,
} from '@/engine';
import { TermTooltip } from './TermTooltip';

interface PostMortemScreenProps {
  outcome: SimulationOutcome;
  mode: 'campaign' | 'endless' | 'sandbox';
  hasNextScenario: boolean;
  onSaveReplay: () => Promise<void>;
  onRetry: () => void;
  onNextScenario?: () => void;
  onDismiss: () => void;
  onOpenManual: (termId: string) => void;
}

export function PostMortemScreen({
  outcome,
  mode,
  hasNextScenario,
  onSaveReplay,
  onRetry,
  onNextScenario,
  onDismiss,
  onOpenManual,
}: PostMortemScreenProps) {
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  if (outcome.status === 'RUNNING') return null;

  const isVictory = outcome.status === 'VICTORY';
  const isSlashed = outcome.status === 'SLASHED';
  const sr = outcome.slashingRecord;

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveReplay();
      setSaved(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Mission Debrief & Post-Mortem"
      className="fixed inset-0 z-[75] bg-black/85 flex items-center justify-center p-4"
    >
      <div
        className={`w-full max-w-2xl terminal-panel p-5 space-y-4 max-h-[90vh] overflow-y-auto ${
          isSlashed
            ? 'border-crt-red shadow-red'
            : isVictory
            ? 'border-crt-phosphor shadow-phosphor'
            : 'border-crt-amber shadow-amber'
        }`}
      >
        {/* Header */}
        <div className="border-b border-crt-border pb-3 flex items-start justify-between gap-3">
          <div>
            <div
              className={`text-xs font-bold tracking-widest ${
                isSlashed
                  ? 'text-crt-red red-glow'
                  : isVictory
                  ? 'text-crt-phosphor phosphor-text'
                  : 'text-crt-amber amber-glow'
              }`}
            >
              {isSlashed
                ? '=== SLASHING POST-MORTEM REPORT ==='
                : isVictory
                ? '=== SCENARIO DEBRIEF // MISSION ACCOMPLISHED ==='
                : '=== SCENARIO DEBRIEF // MISSION FAILED ==='}
            </div>
            <h2 className="text-lg font-bold text-crt-phosphor mt-1">
              {outcome.headline}
            </h2>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            className="terminal-btn px-2 py-1 text-xs"
          >
            [X]
          </button>
        </div>

        {/* Summary & Deciding Rule */}
        <p className="text-xs leading-relaxed text-crt-body">{outcome.summary}</p>

        <div className="border border-crt-border bg-crt-canvas p-3 text-xs">
          <div className="text-[10px] font-bold text-crt-cyan mb-1">
            &gt; CONSENSUS RULE THAT DECIDED THIS OUTCOME
          </div>
          <div className="text-crt-phosphor">{outcome.decidingRule}</div>
        </div>

        {/* Key Metrics Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <div className="border border-crt-border bg-crt-canvas p-2.5">
            <div className="text-[10px] text-crt-bodyDim">EPOCHS</div>
            <div className="text-sm font-bold text-crt-phosphor mt-0.5">
              {outcome.epochsCompleted}
            </div>
          </div>
          <div className="border border-crt-border bg-crt-canvas p-2.5">
            <div className="text-[10px] text-crt-bodyDim">NET YIELD</div>
            <div
              className={`text-sm font-bold mt-0.5 ${
                outcome.netYieldGwei >= 0n ? 'text-crt-phosphor' : 'text-crt-red'
              }`}
            >
              {formatSignedGweiToEth(outcome.netYieldGwei, 4)}
            </div>
          </div>
          <div className="border border-crt-border bg-crt-canvas p-2.5">
            <div className="text-[10px] text-crt-bodyDim">EST. APR</div>
            <div className="text-sm font-bold text-crt-phosphor mt-0.5">
              {(outcome.aprBps / 100).toFixed(2)}%
            </div>
          </div>
          <div className="border border-crt-border bg-crt-canvas p-2.5">
            <div className="text-[10px] text-crt-bodyDim">PROTOCOL HEALTH</div>
            <div
              className={`text-sm font-bold mt-0.5 ${
                outcome.healthScore >= 80
                  ? 'text-crt-phosphor'
                  : outcome.healthScore >= 50
                  ? 'text-crt-amber'
                  : 'text-crt-red'
              }`}
            >
              {outcome.healthScore}/100
            </div>
          </div>
        </div>

        {/* Slashing Timeline Breakdown */}
        {sr && (
          <div className="border border-crt-red/70 bg-crt-red/5 p-3.5 space-y-2 text-xs">
            <div className="font-bold text-crt-red flex items-center justify-between">
              <span>&gt; PECTRA SLASHING EXIT TIMELINE [{sr.offense}]</span>
              <span>CORRELATED: {sr.correlatedSlashedRatioPct.toFixed(1)}%</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
              <div className="border border-crt-border bg-crt-canvas p-2">
                <div className="text-crt-bodyDim">
                  1. Initial{' '}
                  <TermTooltip term="slashing" onOpenManual={onOpenManual}>
                    1/4096 Penalty
                  </TermTooltip>
                </div>
                <div className="text-crt-red font-bold mt-0.5">
                  -{formatGweiToEth(sr.initialPenaltyGwei, 6)} ETH
                </div>
              </div>
              <div className="border border-crt-border bg-crt-canvas p-2">
                <div className="text-crt-bodyDim">
                  2.{' '}
                  <TermTooltip term="whistleblower" onOpenManual={onOpenManual}>
                    Whistleblower Bounty
                  </TermTooltip>
                </div>
                <div className="text-crt-amber font-bold mt-0.5">
                  +{formatGweiToEth(sr.whistleblowerRewardGwei, 6)} ETH paid to VAL_
                  {String(sr.whistleblowerIndex).padStart(3, '0')}
                </div>
              </div>
              <div className="border border-crt-border bg-crt-canvas p-2">
                <div className="text-crt-bodyDim">
                  3.{' '}
                  <TermTooltip
                    term="correlation_penalty"
                    onOpenManual={onOpenManual}
                  >
                    3x Correlation Penalty
                  </TermTooltip>
                </div>
                <div className="text-crt-red font-bold mt-0.5">
                  -{formatGweiToEth(sr.correlationPenaltyGwei, 4)} ETH
                </div>
              </div>
              <div className="border border-crt-border bg-crt-canvas p-2">
                <div className="text-crt-bodyDim">
                  4. Forced Exit -&gt; Withdrawable (E{sr.exitEpoch} -&gt; E
                  {sr.withdrawableEpoch})
                </div>
                <div className="text-crt-phosphor font-bold mt-0.5">
                  FINAL BALANCE: {formatGweiToEth(sr.finalBalanceGwei, 4)} ETH
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Unlocked Mastery Badge */}
        {outcome.unlockedBadge && (
          <div className="border border-crt-phosphor bg-crt-phosphor/10 p-3 flex items-center justify-between gap-2 text-xs">
            <div>
              <div className="text-[10px] text-crt-bodyDim">
                LOCAL MASTERY BADGE UNLOCKED
              </div>
              <div className="text-sm font-bold text-crt-phosphor phosphor-text">
                ★ [{outcome.unlockedBadge.code}] — {outcome.unlockedBadge.title}
              </div>
            </div>
            <span className="text-[10px] text-crt-cyan">
              {process.env.NEXT_PUBLIC_STATIC_MODE === '1'
                ? 'SAVED ON DEVICE'
                : 'SAVED TO SQLITE'}
            </span>
          </div>
        )}

        {/* Actions */}
        <div className="pt-2 border-t border-crt-border flex flex-wrap items-center justify-between gap-2">
          <button
            id="btn-save-replay"
            type="button"
            disabled={saving || saved}
            onClick={handleSave}
            className={`px-3 py-1.5 text-xs font-bold ${
              saved ? 'terminal-btn-primary' : 'terminal-btn'
            }`}
          >
            {saved
              ? process.env.NEXT_PUBLIC_STATIC_MODE === '1'
                ? '[✓ REPLAY SAVED ON DEVICE]'
                : '[✓ REPLAY SAVED TO LOCAL SQLITE]'
              : saving
              ? '[SAVING...]'
              : '[SAVE REPLAY]'}
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              id="btn-postmortem-retry"
              type="button"
              onClick={onRetry}
              className="terminal-btn px-3 py-1.5 text-xs"
            >
              [RETRY {mode.toUpperCase()}]
            </button>
            {isVictory && hasNextScenario && onNextScenario && (
              <button
                id="btn-next-scenario"
                type="button"
                onClick={onNextScenario}
                className="terminal-btn-primary px-3 py-1.5 text-xs font-bold"
              >
                [NEXT SCENARIO &gt;&gt;]
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
