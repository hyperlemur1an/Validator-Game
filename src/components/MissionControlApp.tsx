'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CAMPAIGN_SCENARIOS,
  formatGweiToEth,
  formatSignedGweiToEth,
  ValidatorSimulator,
  type GameMode,
  type PlayerAction,
  type SandboxConfig,
  type ScenarioDefinition,
  type SimulatorSnapshot,
} from '@/engine';
import type {
  BadgeRecord,
  EndlessRunRecord,
  ProfileRecord,
  ReplayRecord,
  ScenarioProgressRecord,
} from '@/db/storage';
import {
  BrowserLocalStorageClient,
  isStaticBrowserMode,
} from '@/lib/browser-storage';
import { TopTelemetryBar } from './dashboard/TopTelemetryBar';
import { ValidatorStatusPane } from './dashboard/ValidatorStatusPane';
import { ForkTreeVisualizer } from './dashboard/ForkTreeVisualizer';
import { SpecTraceDrawer } from './dashboard/SpecTraceDrawer';
import { InterruptDecisionModal } from './gameplay/InterruptDecisionModal';
import { NodeOpsPanel } from './gameplay/NodeOpsPanel';
import { CampaignSelect } from './gameplay/CampaignSelect';
import { SandboxControls } from './gameplay/SandboxControls';
import { ProfileReplaysModal } from './gameplay/ProfileReplaysModal';
import { FieldManualModal } from './learning/FieldManualModal';
import { StarterGuideModal } from './learning/StarterGuideModal';
import { PostMortemScreen } from './learning/PostMortemScreen';
import { TermTooltip } from './learning/TermTooltip';
import { CRTWrapper } from './terminal/CRTWrapper';
import { GlitchBanner } from './terminal/GlitchBanner';
import { CommandBar } from './terminal/CommandBar';

export function MissionControlApp() {
  const staticMode = isStaticBrowserMode();
  const simRef = useRef<ValidatorSimulator | null>(null);
  if (!simRef.current) {
    simRef.current = new ValidatorSimulator({
      mode: 'campaign',
      scenarioId: CAMPAIGN_SCENARIOS[0].id,
      seed: 42069,
    });
  }

  const [snapshot, setSnapshot] = useState<SimulatorSnapshot>(() =>
    simRef.current!.getSnapshot()
  );
  const [isPlaying, setIsPlaying] = useState(false);
  const [simSpeed, setSimSpeed] = useState<1 | 2 | 4>(1);
  const [slotClockSec, setSlotClockSec] = useState(0);
  const [realtimeClock, setRealtimeClock] = useState(false);
  const [interruptTimerSec, setInterruptTimerSec] = useState(12.0);
  const [crtEnabled, setCrtEnabled] = useState(true);
  const [specTraceOpen, setSpecTraceOpen] = useState(true);
  const [campaignDrawerOpen, setCampaignDrawerOpen] = useState(false);

  // Modals
  const [guideOpen, setGuideOpen] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualTermId, setManualTermId] = useState<string | null>(null);
  const [opsOpen, setOpsOpen] = useState(false);
  const [opsTab, setOpsTab] = useState<'client' | 'pectra' | 'maintenance'>('client');
  const [replaysModalOpen, setReplaysModalOpen] = useState(false);
  const [dismissedOutcomeKey, setDismissedOutcomeKey] = useState<string | null>(null);
  const recordedOutcomeRef = useRef<string | null>(null);

  // Local persisted state (SQLite API in local mode, browser localStorage in static GitHub Pages mode)
  const [activeProfile, setActiveProfile] = useState<ProfileRecord | null>(null);
  const [profiles, setProfiles] = useState<ProfileRecord[]>([]);
  const [scenarioProgress, setScenarioProgress] = useState<ScenarioProgressRecord[]>([]);
  const [badges, setBadges] = useState<BadgeRecord[]>([]);
  const [replays, setReplays] = useState<ReplayRecord[]>([]);
  const [leaderboard, setLeaderboard] = useState<EndlessRunRecord[]>([]);
  const [endlessSavedToast, setEndlessSavedToast] = useState(false);

  const syncSnapshot = useCallback(() => {
    if (!simRef.current) return;
    setSnapshot(simRef.current.getSnapshot());
  }, []);

  // Load persisted operator profile on mount (SQLite local API or browser localStorage)
  const loadLocalProfileData = useCallback(async (profileId?: string) => {
    if (staticMode) {
      try {
        const client = new BrowserLocalStorageClient();
        const data = client.getProfileBundle(profileId);
        setActiveProfile(data.profile);
        setProfiles(data.profiles);
        setScenarioProgress(data.scenarioProgress);
        setBadges(data.badges);
        setReplays(data.replays);
        setLeaderboard(data.leaderboard);
        setCrtEnabled(data.profile.preferences.crtEnabled);
        setRealtimeClock(data.profile.preferences.realtimeClock);
        setSimSpeed(data.profile.preferences.simSpeed);
      } catch {
        // Ignore if localStorage blocked
      }
      return;
    }

    try {
      const qs = profileId ? `?profileId=${encodeURIComponent(profileId)}` : '';
      const res = await fetch(`/api/profile${qs}`, { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as {
        profile: ProfileRecord;
        profiles: ProfileRecord[];
        scenarioProgress: ScenarioProgressRecord[];
        badges: BadgeRecord[];
        replays: ReplayRecord[];
        leaderboard: EndlessRunRecord[];
      };
      setActiveProfile(data.profile);
      setProfiles(data.profiles ?? []);
      setScenarioProgress(data.scenarioProgress ?? []);
      setBadges(data.badges ?? []);
      setReplays(data.replays ?? []);
      setLeaderboard(data.leaderboard ?? []);
      if (data.profile?.preferences) {
        setCrtEnabled(data.profile.preferences.crtEnabled);
        setRealtimeClock(data.profile.preferences.realtimeClock);
        setSimSpeed(data.profile.preferences.simSpeed);
      }
    } catch {
      // Keep running seamlessly even if DB API temporarily unavailable
    }
  }, [staticMode]);

  useEffect(() => {
    void loadLocalProfileData();
  }, [loadLocalProfileData]);

  const persistPreferences = useCallback(
    async (patch: { crtEnabled?: boolean; realtimeClock?: boolean; simSpeed?: 1 | 2 | 4 }) => {
      if (!activeProfile) return;
      if (staticMode) {
        try {
          new BrowserLocalStorageClient().updatePreferences(activeProfile.id, patch);
        } catch {
          // Non-fatal
        }
        return;
      }
      try {
        await fetch('/api/profile', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'preferences',
            profileId: activeProfile.id,
            preferences: patch,
          }),
        });
      } catch {
        // Non-fatal
      }
    },
    [activeProfile, staticMode]
  );

  // Record campaign completions & badges automatically
  useEffect(() => {
    const out = snapshot.outcome;
    if (out.status === 'RUNNING') return;
    const key = `${snapshot.mode}:${snapshot.scenario?.id ?? 'none'}:${out.status}:${snapshot.turnCount}`;
    if (recordedOutcomeRef.current === key) return;
    recordedOutcomeRef.current = key;
    setIsPlaying(false);

    if (snapshot.mode === 'campaign' && snapshot.scenario && activeProfile) {
      if (staticMode) {
        try {
          const updated = new BrowserLocalStorageClient().recordScenarioAttempt({
            profileId: activeProfile.id,
            scenarioId: snapshot.scenario.id,
            completed: out.status === 'VICTORY',
            aprBps: out.aprBps,
            healthScore: out.healthScore,
            badgeCode:
              out.status === 'VICTORY' ? snapshot.scenario.badgeCode : undefined,
          });
          setScenarioProgress(updated.scenarioProgress);
          setBadges(updated.badges);
        } catch {
          // Non-fatal
        }
        return;
      }

      void fetch('/api/runs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'scenario',
          profileId: activeProfile.id,
          scenarioId: snapshot.scenario.id,
          completed: out.status === 'VICTORY',
          aprBps: out.aprBps,
          healthScore: out.healthScore,
          badgeCode: out.status === 'VICTORY' ? snapshot.scenario.badgeCode : undefined,
        }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.scenarioProgress) setScenarioProgress(data.scenarioProgress);
          if (data?.badges) setBadges(data.badges);
        })
        .catch(() => {});
    }
  }, [snapshot.outcome, snapshot.mode, snapshot.scenario, snapshot.turnCount, activeProfile, staticMode]);

  const startSession = useCallback(
    (mode: GameMode, scenarioId?: string) => {
      setIsPlaying(false);
      setSlotClockSec(0);
      setDismissedOutcomeKey(null);
      recordedOutcomeRef.current = null;
      setEndlessSavedToast(false);
      simRef.current = new ValidatorSimulator({
        mode,
        scenarioId:
          mode === 'campaign'
            ? scenarioId ?? CAMPAIGN_SCENARIOS[0].id
            : undefined,
        seed: Math.floor(Date.now() % 100000) + 17,
      });
      syncSnapshot();
    },
    [syncSnapshot]
  );

  const handleStepSlot = useCallback(() => {
    if (!simRef.current) return;
    const next = simRef.current.stepSlot();
    setSnapshot(next);
    setSlotClockSec(next.pendingInterrupt ? 4.0 : 12.0);
    if (next.pendingInterrupt) {
      setIsPlaying(false);
      setInterruptTimerSec(12.0);
    }
  }, []);

  const handleAction = useCallback((action: PlayerAction) => {
    if (!simRef.current) return;
    const next = simRef.current.applyAction(action);
    setSnapshot(next);
    setSlotClockSec(0);
  }, []);

  // Auto-Pilot Loop
  useEffect(() => {
    if (!isPlaying || snapshot.pendingInterrupt || snapshot.outcome.status !== 'RUNNING') {
      return;
    }
    const intervalMs = simSpeed === 4 ? 260 : simSpeed === 2 ? 550 : 1100;
    const tick = setInterval(() => {
      handleStepSlot();
    }, intervalMs);
    return () => clearInterval(tick);
  }, [isPlaying, simSpeed, snapshot.pendingInterrupt, snapshot.outcome.status, handleStepSlot]);

  // Smooth visual sub-slot clock pulse during auto-pilot
  useEffect(() => {
    if (!isPlaying || snapshot.pendingInterrupt) return;
    const t = setInterval(() => {
      setSlotClockSec((prev) => (prev + 1.2 >= 12 ? 0.0 : Number((prev + 1.2).toFixed(1))));
    }, 120);
    return () => clearInterval(t);
  }, [isPlaying, snapshot.pendingInterrupt]);

  // Optional Real-Time 12s Clock Countdown during Interrupts
  useEffect(() => {
    if (!realtimeClock || !snapshot.pendingInterrupt) return;
    const t = setInterval(() => {
      setInterruptTimerSec((prev) => {
        if (prev <= 0.2) {
          // Time expired — auto-select last/missed or default safe fallback
          const choices = snapshot.pendingInterrupt?.choices;
          if (choices && choices.length > 0) {
            handleAction(choices[0].action);
          }
          return 12.0;
        }
        return Number((prev - 0.2).toFixed(1));
      });
    }, 200);
    return () => clearInterval(t);
  }, [realtimeClock, snapshot.pendingInterrupt, handleAction]);

  const openManual = useCallback((termId?: string) => {
    setManualTermId(termId ?? null);
    setManualOpen(true);
  }, []);

  const openOpsTab = useCallback((tab: 'client' | 'pectra' | 'maintenance') => {
    setOpsTab(tab);
    setOpsOpen(true);
  }, []);

  // Global Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'Escape') {
        setGuideOpen(false);
        setManualOpen(false);
        setOpsOpen(false);
        setReplaysModalOpen(false);
        return;
      }

      if (guideOpen || manualOpen || opsOpen || replaysModalOpen) return;

      if (e.key === '?') {
        e.preventDefault();
        openManual();
        return;
      }

      if (e.key.toLowerCase() === 'g') {
        e.preventDefault();
        setGuideOpen(true);
        return;
      }

      if (snapshot.pendingInterrupt) {
        const idx = Number(e.key) - 1;
        if (idx >= 0 && idx < snapshot.pendingInterrupt.choices.length) {
          e.preventDefault();
          handleAction(snapshot.pendingInterrupt.choices[idx].action);
        }
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        if (snapshot.outcome.status === 'RUNNING') {
          setIsPlaying((p) => !p);
        }
      } else if (e.key.toLowerCase() === 'n') {
        e.preventDefault();
        handleStepSlot();
      } else if (e.key.toLowerCase() === 'o') {
        e.preventDefault();
        handleAction({ type: 'SKIP_DUTY', reason: 'Manual stand-down' });
      } else if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        openOpsTab('client');
      } else if (e.key.toLowerCase() === 't') {
        e.preventDefault();
        setSpecTraceOpen((s) => !s);
      } else if (e.key.toLowerCase() === 'r') {
        e.preventDefault();
        setReplaysModalOpen(true);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    guideOpen,
    manualOpen,
    opsOpen,
    replaysModalOpen,
    snapshot.pendingInterrupt,
    snapshot.outcome.status,
    handleAction,
    handleStepSlot,
    openManual,
    openOpsTab,
  ]);

  const handleSaveReplay = async () => {
    const title =
      snapshot.mode === 'campaign' && snapshot.scenario
        ? `${snapshot.scenario.number} // ${snapshot.scenario.title} (${snapshot.outcome.status})`
        : snapshot.mode === 'sandbox'
        ? `SANDBOX POST-MORTEM // ${snapshot.outcome.slashingRecord?.offense ?? 'LAB'} (${snapshot.sandboxConfig.correlatedSlashingPct}% CORR)`
        : `ENDLESS RUN // EPOCH ${snapshot.state.epoch} (${snapshot.outcome.status})`;

    const summary = {
      mode: snapshot.mode,
      scenarioId: snapshot.scenario?.id ?? null,
      status: snapshot.outcome.status,
      headline: snapshot.outcome.headline,
      epochsCompleted: snapshot.outcome.epochsCompleted,
      netYieldEth: formatSignedGweiToEth(snapshot.outcome.netYieldGwei, 6),
      aprPct: `${(snapshot.outcome.aprBps / 100).toFixed(2)}%`,
      healthScore: snapshot.outcome.healthScore,
      slashing: snapshot.outcome.slashingRecord
        ? {
            offense: snapshot.outcome.slashingRecord.offense,
            correlatedPct: snapshot.outcome.slashingRecord.correlatedSlashedRatioPct,
            initialPenaltyEth: formatGweiToEth(
              snapshot.outcome.slashingRecord.initialPenaltyGwei,
              6
            ),
            correlationPenaltyEth: formatGweiToEth(
              snapshot.outcome.slashingRecord.correlationPenaltyGwei,
              4
            ),
            finalBalanceEth: formatGweiToEth(
              snapshot.outcome.slashingRecord.finalBalanceGwei,
              4
            ),
          }
        : null,
    };

    const serializableEvents = snapshot.eventFeed.slice(0, 40).map((e) => ({
      timestampLabel: e.timestampLabel,
      severity: e.severity,
      title: e.title,
      detail: e.detail,
      deltaEth: e.deltaGwei !== undefined ? formatSignedGweiToEth(e.deltaGwei, 6) : null,
    }));

    if (staticMode) {
      const client = new BrowserLocalStorageClient();
      const pid = activeProfile?.id ?? client.getProfileBundle().profile.id;
      const saved = client.saveReplay({
        profileId: pid,
        mode: snapshot.mode,
        title,
        summary,
        events: serializableEvents,
      });
      setReplays(saved.replays);
      return;
    }

    const res = await fetch('/api/replays', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profileId: activeProfile?.id,
        mode: snapshot.mode,
        title,
        summary,
        events: serializableEvents,
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as { replays: ReplayRecord[] };
      setReplays(data.replays ?? []);
    }
  };

  const handleSaveEndlessRun = async () => {
    if (!simRef.current) return;
    const totalBal = simRef.current.getTotalPlayerBalanceAndWallet();
    if (staticMode) {
      const client = new BrowserLocalStorageClient();
      const pid = activeProfile?.id ?? client.getProfileBundle().profile.id;
      const saved = client.recordEndlessRun({
        profileId: pid,
        epochsSurvived: snapshot.state.epoch,
        finalBalanceGwei: totalBal.toString(),
        aprBps: snapshot.outcome.aprBps,
        healthScore: snapshot.outcome.healthScore,
        slashed: snapshot.state.healthMetrics.slashingEvents > 0,
      });
      setLeaderboard(saved.leaderboard);
      setEndlessSavedToast(true);
      return;
    }
    const res = await fetch('/api/runs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'endless',
        profileId: activeProfile?.id,
        epochsSurvived: snapshot.state.epoch,
        finalBalanceGwei: totalBal.toString(),
        aprBps: snapshot.outcome.aprBps,
        healthScore: snapshot.outcome.healthScore,
        slashed: snapshot.state.healthMetrics.slashingEvents > 0,
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as { leaderboard: EndlessRunRecord[] };
      setLeaderboard(data.leaderboard ?? []);
      setEndlessSavedToast(true);
    }
  };

  const handleSwitchProfile = async (profileId: string) => {
    if (staticMode) {
      await loadLocalProfileData(profileId);
      return;
    }
    const res = await fetch('/api/profile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'switch', profileId }),
    });
    if (res.ok) {
      await loadLocalProfileData(profileId);
    }
  };

  const handleCreateProfile = async (handle: string) => {
    if (staticMode) {
      const created = new BrowserLocalStorageClient().createProfile(handle);
      await loadLocalProfileData(created.id);
      return;
    }
    const res = await fetch('/api/profile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'create', handle }),
    });
    if (res.ok) {
      const data = (await res.json()) as { profile: ProfileRecord };
      await loadLocalProfileData(data.profile.id);
    }
  };

  const handleDeleteReplay = async (id: string) => {
    if (staticMode) {
      new BrowserLocalStorageClient().deleteReplay(id);
      setReplays((prev) => prev.filter((r) => r.id !== id));
      return;
    }
    const res = await fetch(`/api/replays?id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      setReplays((prev) => prev.filter((r) => r.id !== id));
    }
  };

  const currentScenarioIdx = snapshot.scenario
    ? CAMPAIGN_SCENARIOS.findIndex((s) => s.id === snapshot.scenario?.id)
    : -1;
  const nextScenario =
    currentScenarioIdx >= 0 && currentScenarioIdx + 1 < CAMPAIGN_SCENARIOS.length
      ? CAMPAIGN_SCENARIOS[currentScenarioIdx + 1]
      : null;

  const outcomeKey = `${snapshot.mode}:${snapshot.scenario?.id ?? ''}:${snapshot.outcome.status}:${snapshot.turnCount}`;
  const showPostMortem =
    snapshot.outcome.status !== 'RUNNING' && dismissedOutcomeKey !== outcomeKey;

  const slashingPreview = simRef.current!.previewCorrelatedSlashing(
    snapshot.sandboxConfig.correlatedSlashingPct
  );

  return (
    <CRTWrapper crtEnabled={crtEnabled}>
      <div className="min-h-screen flex flex-col">
        {/* REGION 1: TOP TELEMETRY BAR */}
        <TopTelemetryBar
          snapshot={snapshot}
          mode={snapshot.mode}
          isPlaying={isPlaying}
          simSpeed={simSpeed}
          slotClockSec={slotClockSec}
          realtimeClock={realtimeClock}
          crtEnabled={crtEnabled}
          operatorHandle={activeProfile?.handle ?? 'LOCAL_OPERATOR_01'}
          replaysCount={replays.length}
          badgesCount={badges.length}
          onSelectMode={(m) => startSession(m)}
          onTogglePlay={() => setIsPlaying((p) => !p)}
          onStepSlot={handleStepSlot}
          onChangeSpeed={(spd) => {
            setSimSpeed(spd);
            void persistPreferences({ simSpeed: spd });
          }}
          onToggleRealtimeClock={() => {
            setRealtimeClock((prev) => {
              const next = !prev;
              void persistPreferences({ realtimeClock: next });
              return next;
            });
          }}
          onToggleCrt={() => {
            setCrtEnabled((prev) => {
              const next = !prev;
              void persistPreferences({ crtEnabled: next });
              return next;
            });
          }}
          onOpenGuide={() => setGuideOpen(true)}
          onOpenManual={openManual}
          onOpenReplays={() => setReplaysModalOpen(true)}
        />

        {/* Conditional High-Priority Glitch Alert Banners */}
        {snapshot.state.inInactivityLeak && (
          <GlitchBanner
            severity="WARNING"
            title={`INACTIVITY LEAK ACTIVE (${snapshot.state.epochsSinceFinality} EPOCHS UNFINALIZED)`}
            subtitle="Online validators stay flat (0% drain); offline peers lose stake quadratically until finality recovers."
            actionLabel="[INSPECT SPEC MATH]"
            onAction={() => setSpecTraceOpen(true)}
          />
        )}
        {snapshot.outcome.status === 'SLASHED' && !showPostMortem && (
          <GlitchBanner
            severity="CRITICAL"
            title="VALIDATOR SLASHED & FORCIBLY EXITED"
            subtitle="Equivocation proof executed under Pectra 1/4096 + 3x correlation rules."
            actionLabel="[OPEN POST-MORTEM]"
            onAction={() => setDismissedOutcomeKey(null)}
          />
        )}

        {/* 3-COLUMN MISSION CONTROL WORKSPACE */}
        <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-2.5 p-2.5 min-h-0">
          {/* REGION 2: LEFT PANE — VALIDATOR & INFRASTRUCTURE TELEMETRY */}
          <div className="lg:col-span-3 min-h-0">
            <ValidatorStatusPane
              snapshot={snapshot}
              onSelectValidator={(idx) => {
                simRef.current?.selectPlayerValidator(idx);
                syncSnapshot();
              }}
              onOpenOpsTab={openOpsTab}
              onOpenManual={openManual}
            />
          </div>

          {/* REGION 3: CENTER PANE — LIVE FORK TREE + DECISION TERMINAL / MODE CONTROLS */}
          <div className="lg:col-span-5 flex flex-col gap-2.5 min-h-0">
            <ForkTreeVisualizer
              snapshot={snapshot}
              onAttestBranch={(targetRoot) =>
                handleAction({ type: 'ATTEST_BRANCH', targetRoot })
              }
              onOpenManual={openManual}
            />

            {/* Interrupt Decision Terminal (whenever auto-paused) */}
            {snapshot.pendingInterrupt && (
              <InterruptDecisionModal
                interrupt={snapshot.pendingInterrupt}
                realtimeClock={realtimeClock}
                clockRemainingSec={interruptTimerSec}
                onChoose={handleAction}
                onOpenManual={openManual}
              />
            )}

            {/* Attack & Slashing Lab Sandbox Controls */}
            {snapshot.mode === 'sandbox' && (
              <SandboxControls
                snapshot={snapshot}
                slashingPreview={slashingPreview}
                onUpdateConfig={(patch: Partial<SandboxConfig>) => {
                  if (!simRef.current) return;
                  setSnapshot(simRef.current.updateSandboxConfig(patch));
                }}
                onAction={handleAction}
                onFastForwardExit={() => {
                  if (!simRef.current) return;
                  setSnapshot(simRef.current.fastForwardExitQueue());
                }}
                onResetSandbox={() => startSession('sandbox')}
                onOpenManual={openManual}
              />
            )}

            {/* Campaign Mission Briefing & Chapter Switcher */}
            {snapshot.mode === 'campaign' && snapshot.scenario && !snapshot.pendingInterrupt && (
              <section className="terminal-panel p-3.5 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-crt-border pb-2">
                  <div>
                    <div className="text-[10px] text-crt-cyan font-bold">
                      CHAPTER {snapshot.scenario.number} // {snapshot.scenario.difficulty}
                    </div>
                    <h2 className="text-sm font-bold text-crt-phosphor phosphor-text">
                      {snapshot.scenario.title}
                    </h2>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      id="btn-toggle-chapters"
                      type="button"
                      onClick={() => setCampaignDrawerOpen((o) => !o)}
                      className="terminal-btn px-2.5 py-1 text-[11px] font-bold"
                    >
                      {campaignDrawerOpen ? '[HIDE CHAPTERS]' : '[ALL 8 CHAPTERS]'}
                    </button>
                    <button
                      type="button"
                      onClick={() => startSession('campaign', snapshot.scenario?.id)}
                      className="terminal-btn px-2 py-1 text-[11px]"
                    >
                      [RESTART]
                    </button>
                  </div>
                </div>

                <p className="text-crt-body leading-relaxed">
                  {snapshot.scenario.summary}
                </p>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-crt-bodyDim">KEY CONCEPTS:</span>
                    {snapshot.scenario.glossaryTerms.map((tid) => (
                      <TermTooltip
                        key={tid}
                        term={tid}
                        onOpenManual={openManual}
                      />
                    ))}
                  </div>
                  <span className="text-crt-bodyDim">
                    GOAL: EPOCH {snapshot.state.epoch}/{snapshot.scenario.targetEpochs}
                  </span>
                </div>

                {/* Beginner Quick Action Callout at Slot 1 */}
                {snapshot.turnCount === 0 && (
                  <div className="border border-crt-phosphor/60 bg-crt-phosphor/10 p-2.5 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-crt-phosphor font-bold">
                      &gt; READY AT SLOT 1 — New to this? Read the 2-min Starter Guide, or press Auto-Pilot to begin!
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        id="btn-quick-starter-guide"
                        type="button"
                        onClick={() => setGuideOpen(true)}
                        className="terminal-btn px-2.5 py-1 font-bold text-crt-cyan border-crt-cyan/60 hover:border-crt-cyan"
                      >
                        [★ STARTER GUIDE]
                      </button>
                      <button
                        id="btn-quick-start-auto"
                        type="button"
                        onClick={() => setIsPlaying(true)}
                        className="terminal-btn-primary px-3 py-1 font-bold"
                      >
                        [▶ START AUTO-PILOT]
                      </button>
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* Endless Operator Scoreboard & Fleet Controls */}
            {snapshot.mode === 'endless' && !snapshot.pendingInterrupt && (
              <section className="terminal-panel p-3.5 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-crt-border pb-2">
                  <div>
                    <h2 className="text-sm font-bold text-crt-phosphor phosphor-text">
                      &gt; ENDLESS OPERATOR (IRONMAN FLEET)
                    </h2>
                    <p className="text-[11px] text-crt-bodyDim">
                      Operate 1–5 validators indefinitely. Balance yield, client diversity, local block building, and PeerDAS health.
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      id="btn-save-endless-score"
                      type="button"
                      onClick={() => void handleSaveEndlessRun()}
                      className="terminal-btn-primary px-2.5 py-1 text-[11px] font-bold"
                    >
                      {endlessSavedToast ? '[✓ SCORE SAVED]' : '[SAVE TO LEADERBOARD]'}
                    </button>
                    <button
                      type="button"
                      onClick={() => openOpsTab('pectra')}
                      className="terminal-btn px-2.5 py-1 text-[11px] text-crt-cyan"
                    >
                      [MANAGE FLEET]
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="border border-crt-border bg-crt-canvas p-2.5">
                    <div className="text-[10px] text-crt-bodyDim">EPOCHS SURVIVED</div>
                    <div className="text-base font-bold text-crt-phosphor">
                      {snapshot.state.epoch}
                    </div>
                  </div>
                  <div className="border border-crt-border bg-crt-canvas p-2.5">
                    <div className="text-[10px] text-crt-bodyDim">EST. APR</div>
                    <div className="text-base font-bold text-crt-phosphor">
                      {(snapshot.outcome.aprBps / 100).toFixed(2)}%
                    </div>
                  </div>
                  <div className="border border-crt-border bg-crt-canvas p-2.5">
                    <div className="text-[10px] text-crt-bodyDim">PROTOCOL HEALTH</div>
                    <div className="text-base font-bold text-crt-cyan">
                      {snapshot.outcome.healthScore}/100
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* Expandable 8-Chapter Campaign Selector */}
            {snapshot.mode === 'campaign' && campaignDrawerOpen && (
              <CampaignSelect
                activeScenarioId={snapshot.scenario?.id ?? null}
                progressList={scenarioProgress}
                onSelectScenario={(sc: ScenarioDefinition) => {
                  setCampaignDrawerOpen(false);
                  startSession('campaign', sc.id);
                }}
              />
            )}
          </div>

          {/* REGION 4: RIGHT PANE — EVENT FEED & COLLAPSIBLE SPEC TRACE DRAWER */}
          <div className="lg:col-span-4 min-h-[420px] lg:min-h-0 lg:max-h-[calc(100vh-145px)]">
            <SpecTraceDrawer
              eventFeed={snapshot.eventFeed}
              allTraces={snapshot.allTraces}
              drawerExpanded={specTraceOpen}
              onToggleDrawer={() => setSpecTraceOpen((o) => !o)}
              onOpenManual={openManual}
            />
          </div>
        </main>

        {/* BOTTOM HOTKEY COMMAND BAR */}
        <CommandBar
          isPlaying={isPlaying}
          hasInterrupt={Boolean(snapshot.pendingInterrupt)}
          specTraceOpen={specTraceOpen}
          onTogglePlay={() => setIsPlaying((p) => !p)}
          onStepSlot={handleStepSlot}
          onOpenOps={() => openOpsTab('client')}
          onToggleSpecTrace={() => setSpecTraceOpen((o) => !o)}
          onOpenGuide={() => setGuideOpen(true)}
          onOpenManual={() => openManual()}
          onOpenReplays={() => setReplaysModalOpen(true)}
          onSkipDuty={() =>
            handleAction({ type: 'SKIP_DUTY', reason: 'Manual duty stand-down' })
          }
        />

        {/* MODALS */}
        <StarterGuideModal
          isOpen={guideOpen}
          onClose={() => setGuideOpen(false)}
          onStartAutoPilot={() => {
            if (snapshot.outcome.status === 'RUNNING' && !snapshot.pendingInterrupt) {
              setIsPlaying(true);
            }
          }}
          onStartChapterOne={() => startSession('campaign', CAMPAIGN_SCENARIOS[0].id)}
          onOpenManual={openManual}
        />

        <FieldManualModal
          isOpen={manualOpen}
          initialTermId={manualTermId}
          onClose={() => setManualOpen(false)}
        />

        <NodeOpsPanel
          isOpen={opsOpen}
          initialTab={opsTab}
          snapshot={snapshot}
          onAction={handleAction}
          onSelectValidator={(idx) => {
            simRef.current?.selectPlayerValidator(idx);
            syncSnapshot();
          }}
          onClose={() => setOpsOpen(false)}
          onOpenManual={openManual}
        />

        <ProfileReplaysModal
          isOpen={replaysModalOpen}
          activeProfile={activeProfile}
          profiles={profiles}
          badges={badges}
          replays={replays}
          leaderboard={leaderboard}
          onSwitchProfile={handleSwitchProfile}
          onCreateProfile={handleCreateProfile}
          onDeleteReplay={handleDeleteReplay}
          onClose={() => setReplaysModalOpen(false)}
        />

        {showPostMortem && (
          <PostMortemScreen
            outcome={snapshot.outcome}
            mode={snapshot.mode}
            hasNextScenario={Boolean(nextScenario)}
            onSaveReplay={handleSaveReplay}
            onRetry={() => startSession(snapshot.mode, snapshot.scenario?.id)}
            onNextScenario={
              nextScenario
                ? () => startSession('campaign', nextScenario.id)
                : undefined
            }
            onDismiss={() => setDismissedOutcomeKey(outcomeKey)}
            onOpenManual={openManual}
          />
        )}
      </div>
    </CRTWrapper>
  );
}
