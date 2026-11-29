'use client';

import React from 'react';
import {
  SLOTS_PER_EPOCH,
  type GameMode,
  type SimulatorSnapshot,
} from '@/engine';
import { MainnetTranslatorBadge } from '../learning/MainnetTranslatorBadge';
import { TermTooltip } from '../learning/TermTooltip';
import { ScanlineToggle } from '../terminal/ScanlineToggle';

interface TopTelemetryBarProps {
  snapshot: SimulatorSnapshot;
  mode: GameMode;
  isPlaying: boolean;
  simSpeed: 1 | 2 | 4;
  slotClockSec: number;
  realtimeClock: boolean;
  crtEnabled: boolean;
  operatorHandle: string;
  replaysCount: number;
  badgesCount: number;
  onSelectMode: (mode: GameMode) => void;
  onTogglePlay: () => void;
  onStepSlot: () => void;
  onChangeSpeed: (speed: 1 | 2 | 4) => void;
  onToggleRealtimeClock: () => void;
  onToggleCrt: () => void;
  onOpenGuide: () => void;
  onOpenManual: (termId?: string) => void;
  onOpenReplays: () => void;
}

export function TopTelemetryBar({
  snapshot,
  mode,
  isPlaying,
  simSpeed,
  slotClockSec,
  realtimeClock,
  crtEnabled,
  operatorHandle,
  replaysCount,
  badgesCount,
  onSelectMode,
  onTogglePlay,
  onStepSlot,
  onChangeSpeed,
  onToggleRealtimeClock,
  onToggleCrt,
  onOpenGuide,
  onOpenManual,
  onOpenReplays,
}: TopTelemetryBarProps) {
  const { state, pendingInterrupt } = snapshot;
  const slotInEpoch = (state.slot % SLOTS_PER_EPOCH) + 1;
  const filledBlocks = Math.min(SLOTS_PER_EPOCH, slotInEpoch);
  const asciiBar =
    '█'.repeat(filledBlocks) + '░'.repeat(Math.max(0, SLOTS_PER_EPOCH - filledBlocks));

  const finalityBadge = state.inInactivityLeak
    ? {
        label: `INACTIVITY LEAK [GAP ${state.epochsSinceFinality}]`,
        cls: 'border-crt-red bg-crt-red/20 text-crt-red animate-crt-blink font-bold',
        term: 'inactivity_leak',
      }
    : state.epochsSinceFinality > 2
    ? {
        label: `UNFINALIZED [${state.epochsSinceFinality}/4 TO LEAK]`,
        cls: 'border-crt-amber bg-crt-amber/15 text-crt-amber font-bold',
        term: 'finality',
      }
    : state.finalizedCheckpoint.epoch > 0
    ? {
        label: `FINALIZED E${state.finalizedCheckpoint.epoch}`,
        cls: 'border-crt-phosphor bg-crt-phosphor/15 text-crt-phosphor font-bold',
        term: 'finality',
      }
    : {
        label: `JUSTIFIED E${state.currentJustifiedCheckpoint.epoch}`,
        cls: 'border-crt-borderBright bg-crt-panelAlt text-crt-phosphor',
        term: 'casper_ffg',
      };

  return (
    <header className="border-b border-crt-border bg-crt-panel px-3 py-2 space-y-2">
      {/* Row 1: Brand + Mode Switcher + Operator Profile + Manual/CRT */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-sm md:text-base font-bold tracking-wider text-crt-phosphor phosphor-text flex items-center gap-2">
            <span>&gt;_ VALIDATOR_LIFE</span>
            <span className="text-[10px] px-1.5 py-0.5 border border-crt-border text-crt-bodyDim font-normal">
              v1.0 [LOCAL_ONLY]
            </span>
          </h1>

          {/* Mode Switcher */}
          <nav aria-label="Game Modes" className="flex items-center gap-1">
            {(
              [
                { id: 'campaign', label: '[CAMPAIGN]' },
                { id: 'endless', label: '[ENDLESS]' },
                { id: 'sandbox', label: '[SANDBOX]' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                id={`btn-mode-${m.id}`}
                type="button"
                onClick={() => onSelectMode(m.id)}
                className={`px-2 py-1 text-xs font-bold tracking-wide ${
                  mode === m.id
                    ? 'terminal-btn-primary phosphor-text'
                    : 'terminal-btn text-crt-bodyDim'
                }`}
              >
                {m.label}
              </button>
            ))}
          </nav>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            id="btn-open-profile-replays"
            type="button"
            onClick={onOpenReplays}
            className="terminal-btn px-2 py-1 text-xs flex items-center gap-1.5"
            title="Switch local operator profile, view saved replays & endless leaderboard"
          >
            <span className="text-crt-phosphor">@</span>
            <span>{operatorHandle}</span>
            <span className="text-crt-muted">|</span>
            <span className="text-crt-cyan">★{badgesCount}</span>
            <span className="text-crt-muted">|</span>
            <span>REPLAYS:{replaysCount}</span>
          </button>

          <ScanlineToggle enabled={crtEnabled} onToggle={onToggleCrt} />

          <button
            id="btn-open-starter-guide"
            type="button"
            onClick={onOpenGuide}
            className="terminal-btn-primary px-2 py-1 text-xs font-bold"
            title="New to Ethereum or this screen? Open the 2-minute plain-English Starter Guide (Hotkey: G)"
          >
            [★ STARTER GUIDE]
          </button>

          <button
            id="btn-open-manual"
            type="button"
            onClick={() => onOpenManual()}
            className="terminal-btn px-2 py-1 text-xs text-crt-cyan border-crt-cyan/50 hover:border-crt-cyan"
          >
            [? FIELD MANUAL]
          </button>
        </div>
      </div>

      {/* Row 2: Live Epoch/Slot Clock + Finality Badge + Simulation Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-crt-border/70 text-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2 bg-crt-canvas border border-crt-border px-2.5 py-1">
            <TermTooltip term="epoch" onOpenManual={onOpenManual}>
              EPOCH {String(state.epoch).padStart(3, '0')}
            </TermTooltip>
            <span className="text-crt-muted">//</span>
            <TermTooltip term="slot" onOpenManual={onOpenManual}>
              SLOT {String(state.slot).padStart(3, '0')}
            </TermTooltip>
            <span className="text-crt-phosphor font-bold">
              [{slotClockSec.toFixed(1).padStart(4, '0')}s / 12.0s]
            </span>
            <span
              className="text-crt-phosphor tracking-tight hidden sm:inline"
              title={`Slot ${slotInEpoch} of ${SLOTS_PER_EPOCH} in current minimal epoch`}
            >
              [{asciiBar}] {slotInEpoch}/{SLOTS_PER_EPOCH}
            </span>
          </div>

          <MainnetTranslatorBadge onOpenManual={onOpenManual} />

          <div className={`px-2 py-1 border text-[11px] ${finalityBadge.cls}`}>
            <TermTooltip
              term={finalityBadge.term}
              onOpenManual={onOpenManual}
              className="!text-inherit !no-underline"
            >
              {finalityBadge.label}
            </TermTooltip>
          </div>
        </div>

        {/* Simulation Playback Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            id="btn-play-pause"
            type="button"
            disabled={Boolean(pendingInterrupt) || snapshot.outcome.status !== 'RUNNING'}
            onClick={onTogglePlay}
            className={`px-2.5 py-1 text-xs font-bold ${
              isPlaying ? 'terminal-btn-amber' : 'terminal-btn-primary'
            }`}
          >
            {pendingInterrupt
              ? '[PAUSED: DECISION]'
              : isPlaying
              ? '[|| PAUSE]'
              : '[▶ AUTO-PILOT]'}
          </button>

          <button
            id="btn-step-slot"
            type="button"
            disabled={Boolean(pendingInterrupt) || snapshot.outcome.status !== 'RUNNING'}
            onClick={onStepSlot}
            className="terminal-btn px-2.5 py-1 text-xs font-bold"
          >
            [STEP +1 SLOT]
          </button>

          <div className="flex items-center border border-crt-border bg-crt-canvas">
            {([1, 2, 4] as const).map((spd) => (
              <button
                key={spd}
                type="button"
                onClick={() => onChangeSpeed(spd)}
                className={`px-2 py-1 text-[11px] font-bold ${
                  simSpeed === spd
                    ? 'bg-crt-phosphor/20 text-crt-phosphor'
                    : 'text-crt-bodyDim hover:text-crt-phosphor'
                }`}
              >
                {spd}x
              </button>
            ))}
          </div>

          <button
            id="btn-toggle-realtime"
            type="button"
            onClick={onToggleRealtimeClock}
            title="Optional 12-second real-time pressure clock during slot interrupts"
            className={`px-2 py-1 text-[11px] ${
              realtimeClock ? 'terminal-btn-amber' : 'terminal-btn text-crt-bodyDim'
            }`}
          >
            [12s CLOCK: {realtimeClock ? 'ON' : 'OFF'}]
          </button>
        </div>
      </div>
    </header>
  );
}
