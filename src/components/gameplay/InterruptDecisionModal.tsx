'use client';

import React from 'react';
import type { InterruptPrompt, PlayerAction } from '@/engine';
import { TermTooltip } from '../learning/TermTooltip';

interface InterruptDecisionModalProps {
  interrupt: InterruptPrompt;
  realtimeClock: boolean;
  clockRemainingSec: number;
  onChoose: (action: PlayerAction) => void;
  onOpenManual: (termId: string) => void;
}

export function InterruptDecisionModal({
  interrupt,
  realtimeClock,
  clockRemainingSec,
  onChoose,
  onOpenManual,
}: InterruptDecisionModalProps) {
  const isDangerKind =
    interrupt.kind === 'BACKUP_FAILOVER' ||
    interrupt.kind === 'CLIENT_BUG_LEAK' ||
    interrupt.kind === 'PEERGAS_UNAVAILABLE';

  return (
    <section
      data-interrupt-kind={interrupt.kind}
      className={`terminal-panel p-4 space-y-3 ${
        isDangerKind
          ? 'border-crt-amber shadow-amber'
          : 'border-crt-phosphor shadow-phosphor'
      }`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-crt-border pb-2.5">
        <div>
          <div className="flex items-center gap-2 text-[11px] font-bold">
            <span
              className={`px-1.5 py-0.5 border animate-crt-blink ${
                isDangerKind
                  ? 'border-crt-amber text-crt-amber bg-crt-amber/15'
                  : 'border-crt-phosphor text-crt-phosphor bg-crt-phosphor/15'
              }`}
            >
              AUTO-PAUSED // TACTICAL DECISION
            </span>
            <span className="text-crt-bodyDim">
              EPOCH {interrupt.epoch} // SLOT {interrupt.slot}
            </span>
          </div>
          <h2 className="text-sm md:text-base font-bold text-crt-phosphor phosphor-text mt-1">
            {interrupt.title}
          </h2>
          <p className="text-xs text-crt-amber mt-0.5">{interrupt.subtitle}</p>
        </div>

        {realtimeClock && (
          <div className="px-2.5 py-1 border border-crt-amber bg-crt-amber/10 text-xs text-crt-amber font-bold">
            DEADLINE: {clockRemainingSec.toFixed(1)}s
          </div>
        )}
      </div>

      {/* Plain-English Briefing */}
      <p className="text-xs leading-relaxed text-crt-body bg-crt-canvas border border-crt-border p-3">
        {interrupt.briefing}
      </p>

      {/* Related Glossary Pills */}
      {interrupt.glossaryTerms.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="text-crt-bodyDim">LEARN MORE:</span>
          {interrupt.glossaryTerms.map((termId) => (
            <TermTooltip
              key={termId}
              term={termId}
              onOpenManual={onOpenManual}
            />
          ))}
        </div>
      )}

      {/* Action Choices */}
      <div className="space-y-2 pt-1">
        {interrupt.choices.map((choice) => {
          const riskStyle =
            choice.risk === 'CRITICAL'
              ? 'border-crt-red/80 hover:border-crt-red hover:bg-crt-red/10'
              : choice.risk === 'HIGH'
              ? 'border-crt-amber/80 hover:border-crt-amber hover:bg-crt-amber/10'
              : choice.risk === 'MODERATE'
              ? 'border-crt-cyan/60 hover:border-crt-cyan hover:bg-crt-cyan/10'
              : 'border-crt-borderBright hover:border-crt-phosphor hover:bg-crt-phosphor/10';

          const riskBadge =
            choice.risk === 'CRITICAL'
              ? 'text-crt-red border-crt-red'
              : choice.risk === 'HIGH'
              ? 'text-crt-amber border-crt-amber'
              : choice.risk === 'MODERATE'
              ? 'text-crt-cyan border-crt-cyan'
              : 'text-crt-phosphor border-crt-phosphor';

          return (
            <button
              key={choice.id}
              id={`btn-choice-${choice.id}`}
              type="button"
              onClick={() => onChoose(choice.action)}
              className={`w-full text-left p-3 border bg-crt-canvas transition-colors ${riskStyle}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-crt-phosphor">
                  <span className="text-crt-cyan mr-1.5">[{choice.hotkey}]</span>
                  {choice.label}
                </div>
                <span className={`px-1.5 py-0.5 text-[10px] border font-bold ${riskBadge}`}>
                  RISK: {choice.risk}
                </span>
              </div>
              <p className="text-[11px] text-crt-body mt-1">{choice.description}</p>
              <div className="text-[10px] text-crt-bodyDim mt-1">
                &gt; PROTOCOL NOTE: {choice.protocolHint}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
