'use client';

import React from 'react';
import { isStaticBrowserMode } from '@/lib/browser-storage';
import { HotkeyLegend } from './HotkeyLegend';

interface CommandBarProps {
  isPlaying: boolean;
  hasInterrupt: boolean;
  specTraceOpen: boolean;
  onTogglePlay: () => void;
  onStepSlot: () => void;
  onOpenOps: () => void;
  onToggleSpecTrace: () => void;
  onOpenGuide: () => void;
  onOpenManual: () => void;
  onOpenReplays: () => void;
  onSkipDuty: () => void;
}

export function CommandBar({
  isPlaying,
  hasInterrupt,
  specTraceOpen,
  onTogglePlay,
  onStepSlot,
  onOpenOps,
  onToggleSpecTrace,
  onOpenGuide,
  onOpenManual,
  onOpenReplays,
  onSkipDuty,
}: CommandBarProps) {
  const staticMode = isStaticBrowserMode();
  return (
    <footer className="border-t border-crt-border bg-crt-panel px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
      <HotkeyLegend
        items={[
          {
            keyLabel: 'SPACE',
            label: isPlaying ? 'PAUSE' : 'AUTO',
            onClick: onTogglePlay,
            active: isPlaying,
            disabled: hasInterrupt,
          },
          {
            keyLabel: 'N',
            label: 'STEP SLOT',
            onClick: onStepSlot,
            disabled: hasInterrupt,
          },
          {
            keyLabel: 'O',
            label: 'SKIP DUTY',
            onClick: onSkipDuty,
            disabled: hasInterrupt,
          },
          {
            keyLabel: 'M',
            label: 'NODE OPS',
            onClick: onOpenOps,
          },
          {
            keyLabel: 'T',
            label: 'SPEC TRACE',
            onClick: onToggleSpecTrace,
            active: specTraceOpen,
          },
          {
            keyLabel: 'R',
            label: 'REPLAYS',
            onClick: onOpenReplays,
          },
          {
            keyLabel: 'G',
            label: 'GUIDE',
            onClick: onOpenGuide,
          },
          {
            keyLabel: '?',
            label: 'MANUAL',
            onClick: onOpenManual,
          },
        ]}
      />
      <div className="text-[11px] text-crt-bodyDim flex items-center gap-2">
        <span className="text-crt-phosphor">●</span>
        <span>{staticMode ? 'BROWSER_SANDBOX' : '127.0.0.1 LOCAL_ENGINE'}</span>
        <span className="text-crt-muted">|</span>
        <span>ZERO OUTBOUND TRAFFIC</span>
      </div>
    </footer>
  );
}
