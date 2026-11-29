'use client';

import React, { useState } from 'react';
import { formatGweiToEth } from '@/engine';
import { isStaticBrowserMode } from '@/lib/browser-storage';
import type {
  BadgeRecord,
  EndlessRunRecord,
  ProfileRecord,
  ReplayRecord,
} from '@/db/storage';

interface ProfileReplaysModalProps {
  isOpen: boolean;
  activeProfile: ProfileRecord | null;
  profiles: ProfileRecord[];
  badges: BadgeRecord[];
  replays: ReplayRecord[];
  leaderboard: EndlessRunRecord[];
  onSwitchProfile: (profileId: string) => Promise<void>;
  onCreateProfile: (handle: string) => Promise<void>;
  onDeleteReplay: (id: string) => Promise<void>;
  onClose: () => void;
}

export function ProfileReplaysModal({
  isOpen,
  activeProfile,
  profiles,
  badges,
  replays,
  leaderboard,
  onSwitchProfile,
  onCreateProfile,
  onDeleteReplay,
  onClose,
}: ProfileReplaysModalProps) {
  const [tab, setTab] = useState<'replays' | 'leaderboard' | 'profiles'>('replays');
  const [newHandle, setNewHandle] = useState('');
  const [selectedReplayId, setSelectedReplayId] = useState<string | null>(null);
  const staticMode = isStaticBrowserMode();

  if (!isOpen) return null;

  const selectedReplay =
    replays.find((r) => r.id === selectedReplayId) ?? replays[0] ?? null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newHandle.trim()) return;
    await onCreateProfile(newHandle.trim());
    setNewHandle('');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Local Operator Profiles, Replays & Leaderboard"
      className="fixed inset-0 z-[80] bg-black/80 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[85vh] terminal-panel border-crt-phosphor shadow-phosphor flex flex-col overflow-hidden text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="terminal-panel-header px-4 py-2.5 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-crt-phosphor phosphor-text">
              {staticMode
                ? '> LOCAL_BROWSER_ARCHIVE // On-Device Private Storage'
                : '> LOCAL_SQLITE_ARCHIVE // ./data/validator-life.db'}
            </h2>
            <p className="text-[11px] text-crt-bodyDim">
              Active Operator: {activeProfile?.handle ?? 'LOCAL_OPERATOR_01'} |{' '}
              {staticMode
                ? '100% Private Browser Storage (Zero Server)'
                : '100% Local Persistence (STORAGE_MODE=local)'}
            </p>
          </div>
          <button
            id="btn-close-replays"
            type="button"
            onClick={onClose}
            className="terminal-btn px-2.5 py-1"
          >
            [ESC] CLOSE
          </button>
        </div>

        <div className="px-4 py-2 border-b border-crt-border bg-crt-canvas flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setTab('replays')}
            className={`px-3 py-1 font-bold ${
              tab === 'replays' ? 'terminal-btn-primary' : 'terminal-btn'
            }`}
          >
            [SAVED REPLAYS ({replays.length})]
          </button>
          <button
            type="button"
            onClick={() => setTab('leaderboard')}
            className={`px-3 py-1 font-bold ${
              tab === 'leaderboard' ? 'terminal-btn-primary' : 'terminal-btn'
            }`}
          >
            [LOCAL ENDLESS LEADERBOARD ({leaderboard.length})]
          </button>
          <button
            type="button"
            onClick={() => setTab('profiles')}
            className={`px-3 py-1 font-bold ${
              tab === 'profiles' ? 'terminal-btn-primary' : 'terminal-btn'
            }`}
          >
            [PROFILES &amp; BADGES ({badges.length})]
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 bg-crt-panel">
          {tab === 'replays' && (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-5 space-y-1.5">
                {replays.length === 0 ? (
                  <div className="border border-crt-border bg-crt-canvas p-4 text-crt-bodyDim">
                    No saved replays yet. Complete a scenario or trigger a Sandbox Post-Mortem and click [SAVE REPLAY]!
                  </div>
                ) : (
                  replays.map((rep) => (
                    <div
                      key={rep.id}
                      onClick={() => setSelectedReplayId(rep.id)}
                      className={`p-2.5 border cursor-pointer ${
                        selectedReplay?.id === rep.id
                          ? 'border-crt-phosphor bg-crt-phosphor/10'
                          : 'border-crt-border bg-crt-canvas hover:border-crt-borderBright'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-crt-phosphor truncate">
                          {rep.title}
                        </span>
                        <span className="text-[10px] text-crt-cyan shrink-0">
                          {rep.mode.toUpperCase()}
                        </span>
                      </div>
                      <div className="text-[10px] text-crt-bodyDim mt-1 flex justify-between">
                        <span>{new Date(rep.createdAt).toLocaleString()}</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void onDeleteReplay(rep.id);
                          }}
                          className="text-crt-red hover:underline"
                        >
                          [DEL]
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="md:col-span-7 border border-crt-border bg-crt-canvas p-3 space-y-2.5">
                {!selectedReplay ? (
                  <div className="text-crt-bodyDim">Select a saved replay to inspect its post-mortem log.</div>
                ) : (
                  <>
                    <div className="border-b border-crt-border pb-2">
                      <div className="font-bold text-crt-phosphor text-sm">
                        {selectedReplay.title}
                      </div>
                      <div className="text-[10px] text-crt-bodyDim">
                        REPLAY ID: {selectedReplay.id} | MODE: {selectedReplay.mode.toUpperCase()}
                      </div>
                    </div>

                    <div className="bg-crt-panel border border-crt-border p-2.5 text-[11px] space-y-1">
                      <div className="text-crt-cyan font-bold">POST-MORTEM SUMMARY</div>
                      <pre className="whitespace-pre-wrap text-crt-body text-[10px] overflow-x-auto">
                        {JSON.stringify(selectedReplay.summary, null, 2)}
                      </pre>
                    </div>

                    <div className="space-y-1 max-h-60 overflow-y-auto">
                      <div className="text-crt-phosphor font-bold text-[11px]">
                        RECORDED EVENTS ({selectedReplay.events.length})
                      </div>
                      {selectedReplay.events.slice(0, 25).map((ev, idx) => {
                        const row = ev as {
                          timestampLabel?: string;
                          title?: string;
                          detail?: string;
                        };
                        return (
                          <div
                            key={idx}
                            className="border border-crt-border/60 bg-crt-panel px-2 py-1 text-[10px]"
                          >
                            <span className="text-crt-cyan font-bold mr-1.5">
                              [{row.timestampLabel ?? `#${idx + 1}`}]
                            </span>
                            <span className="text-crt-phosphor font-bold">
                              {row.title ?? 'EVENT'}
                            </span>
                            {row.detail && (
                              <div className="text-crt-bodyDim mt-0.5">{row.detail}</div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {tab === 'leaderboard' && (
            <div className="border border-crt-border bg-crt-canvas overflow-x-auto">
              {leaderboard.length === 0 ? (
                <div className="p-4 text-crt-bodyDim">
                  No Endless Operator runs recorded yet. Switch to [ENDLESS] mode and save your score!
                </div>
              ) : (
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-crt-border bg-crt-panelAlt text-[10px] text-crt-cyan">
                      <th className="p-2">#</th>
                      <th className="p-2">OPERATOR</th>
                      <th className="p-2">EPOCHS</th>
                      <th className="p-2">FINAL BALANCE</th>
                      <th className="p-2">APR</th>
                      <th className="p-2">HEALTH</th>
                      <th className="p-2">STATUS</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-crt-border/50">
                    {leaderboard.map((run, idx) => (
                      <tr key={run.id} className="hover:bg-crt-panel">
                        <td className="p-2 text-crt-bodyDim">{idx + 1}</td>
                        <td className="p-2 font-bold text-crt-phosphor">
                          {run.handle ?? run.profileId}
                        </td>
                        <td className="p-2">{run.epochsSurvived}</td>
                        <td className="p-2 text-crt-phosphor">
                          {formatGweiToEth(BigInt(run.finalBalanceGwei), 4)} ETH
                        </td>
                        <td className="p-2">{(run.aprBps / 100).toFixed(2)}%</td>
                        <td className="p-2 font-bold">{run.healthScore}/100</td>
                        <td className="p-2">
                          <span
                            className={
                              run.slashed ? 'text-crt-red font-bold' : 'text-crt-phosphor'
                            }
                          >
                            {run.slashed ? 'SLASHED' : 'CLEAN'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {tab === 'profiles' && (
            <div className="space-y-4">
              <div className="border border-crt-border bg-crt-canvas p-3 space-y-2">
                <div className="font-bold text-crt-phosphor">
                  SWITCH OR CREATE LOCAL OPERATOR PROFILE
                </div>
                <div className="flex flex-wrap gap-2">
                  {profiles.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => void onSwitchProfile(p.id)}
                      className={`px-3 py-1.5 font-bold ${
                        p.id === activeProfile?.id
                          ? 'terminal-btn-primary'
                          : 'terminal-btn'
                      }`}
                    >
                      @{p.handle}
                      {p.id === activeProfile?.id ? ' [ACTIVE]' : ''}
                    </button>
                  ))}
                </div>

                <form onSubmit={handleCreate} className="flex flex-wrap gap-2 pt-2">
                  <input
                    type="text"
                    value={newHandle}
                    onChange={(e) => setNewHandle(e.target.value)}
                    placeholder="NEW_OPERATOR_HANDLE"
                    maxLength={24}
                    className="bg-crt-panel border border-crt-border px-2.5 py-1 text-crt-phosphor focus:border-crt-phosphor focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="terminal-btn-primary px-3 py-1 font-bold"
                  >
                    [+ CREATE LOCAL PROFILE]
                  </button>
                </form>
              </div>

              <div className="border border-crt-border bg-crt-canvas p-3 space-y-2">
                <div className="font-bold text-crt-cyan">
                  UNLOCKED MASTERY BADGES ({badges.length}/8)
                </div>
                {badges.length === 0 ? (
                  <div className="text-crt-bodyDim">
                    Complete Guided Campaign chapters to earn local Ethereum Mastery Badges!
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {badges.map((b) => (
                      <span
                        key={b.id}
                        className="px-2.5 py-1 border border-crt-phosphor bg-crt-phosphor/10 text-crt-phosphor font-bold"
                      >
                        ★ {b.badgeCode}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
