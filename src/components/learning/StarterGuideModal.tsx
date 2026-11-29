'use client';

import React, { useState } from 'react';
import { CAMPAIGN_SCENARIOS } from '@/engine';

interface StarterGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  onStartAutoPilot: () => void;
  onStartChapterOne: () => void;
  onOpenManual: (termId?: string) => void;
}

const GUIDE_TABS = [
  { id: 'basics', num: '01', label: 'WHAT IS THIS?' },
  { id: 'screen', num: '02', label: 'SCREEN TOUR' },
  { id: 'play', num: '03', label: 'FIRST 60 SEC' },
  { id: 'modes', num: '04', label: 'MODES & RULES' },
  { id: 'jargon', num: '05', label: 'JARGON DECODER' },
] as const;

type GuideTabId = (typeof GUIDE_TABS)[number]['id'];

const JARGON_DECODER: Array<{
  screenLabel: string;
  plainEnglish: string;
  termId: string;
}> = [
  {
    screenLabel: 'SLOT / EPOCH',
    plainEnglish:
      '12-second tick of the clock / 8-slot "pay period" where rewards settle and checkpoints lock.',
    termId: 'epoch',
  },
  {
    screenLabel: 'ATTESTATION (SRC/TGT/HEAD)',
    plainEnglish:
      'Your routine vote confirming the latest block. This is ~85% of your steady validator income.',
    termId: 'attestation',
  },
  {
    screenLabel: 'EFFECTIVE BALANCE & HYSTERESIS',
    plainEnglish:
      'Your whole-ETH "reward tier" (e.g. 32 ETH), with a -0.25 / +1.25 ETH thermostat cushion so it does not flicker.',
    termId: 'hysteresis',
  },
  {
    screenLabel: 'FINALITY (CASPER FFG)',
    plainEnglish:
      'The "wet cement dries" moment when 2/3 of the network locks past blocks in stone forever.',
    termId: 'finality',
  },
  {
    screenLabel: 'LMD-GHOST & PROPOSER BOOST',
    plainEnglish:
      'Tie-breaker rules picking the winning chain. Blocks arriving before 4.0s get a 40% head start.',
    termId: 'proposer_boost',
  },
  {
    screenLabel: 'REORG / ORPHAN',
    plainEnglish:
      'When a late block gets left behind on a side branch and replaced by an on-time block.',
    termId: 'reorg',
  },
  {
    screenLabel: 'MEV-BOOST / TIMING GAME',
    plainEnglish:
      'Outsourcing block building for bigger tips — higher profit, but waiting too long risks losing the block.',
    termId: 'mev_boost',
  },
  {
    screenLabel: 'SYNC COMMITTEE',
    plainEnglish:
      'A lucky VIP squad that helps light wallets verify Ethereum. Pays extra rewards every single slot!',
    termId: 'sync_committee',
  },
  {
    screenLabel: 'SLASHING & SLASHING_PROT_DB',
    plainEnglish:
      'Heavy penalty + forced exit for signing two conflicting stories at once. Keep SLASHING_PROT_DB ARMED!',
    termId: 'slashing',
  },
  {
    screenLabel: 'CLIENT DIVERSITY ([58%!])',
    plainEnglish:
      'Running minority software so a bug in the most popular client cannot knock you offline with the crowd.',
    termId: 'client_diversity',
  },
  {
    screenLabel: 'INACTIVITY LEAK',
    plainEnglish:
      'Emergency mode when >1/3 of validators go offline: offline nodes lose stake until online nodes reach 2/3 again.',
    termId: 'inactivity_leak',
  },
  {
    screenLabel: 'PECTRA (0x01 -> 0x02)',
    plainEnglish:
      'Modern upgrade letting one validator auto-compound and hold up to 2,048 ETH instead of capping at 32 ETH.',
    termId: 'credentials_0x01_0x02',
  },
  {
    screenLabel: 'PEERDAS (128 COLUMNS)',
    plainEnglish:
      'Fusaka data check where nodes verify blob pieces so a sneaky proposer cannot hide transaction data.',
    termId: 'peerdas',
  },
  {
    screenLabel: 'GWEI',
    plainEnglish:
      'One billionth of 1 ETH — microscopic pennies so Ethereum math never suffers rounding errors.',
    termId: 'gwei',
  },
];

export function StarterGuideModal({
  isOpen,
  onClose,
  onStartAutoPilot,
  onStartChapterOne,
  onOpenManual,
}: StarterGuideModalProps) {
  const [activeTab, setActiveTab] = useState<GuideTabId>('basics');

  if (!isOpen) return null;

  const currentIdx = GUIDE_TABS.findIndex((t) => t.id === activeTab);
  const hasPrev = currentIdx > 0;
  const hasNext = currentIdx < GUIDE_TABS.length - 1;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Validator Life Beginner Starter Guide"
      className="fixed inset-0 z-[80] bg-black/85 flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[88vh] terminal-panel border-crt-phosphor shadow-phosphor flex flex-col overflow-hidden text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="terminal-panel-header px-4 py-2.5 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-crt-phosphor phosphor-text">
              [★] STARTER GUIDE // ZERO-JARGON PRIMER &amp; FLIGHT BRIEFING
            </h2>
            <p className="text-[11px] text-crt-bodyDim">
              Looks like the controls to a rocket ship? Don&apos;t worry — 2 minutes here and you&apos;ll feel right at home.
            </p>
          </div>
          <button
            id="btn-close-starter-guide"
            type="button"
            onClick={onClose}
            className="terminal-btn px-2.5 py-1 text-xs shrink-0"
          >
            [ESC] CLOSE
          </button>
        </div>

        {/* Step Tabs */}
        <div className="px-4 py-2 border-b border-crt-border bg-crt-canvas flex flex-wrap gap-1.5">
          {GUIDE_TABS.map((tab) => {
            const active = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                id={`btn-guide-tab-${tab.id}`}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-2.5 py-1 text-[11px] font-bold ${
                  active ? 'terminal-btn-primary phosphor-text' : 'terminal-btn text-crt-bodyDim'
                }`}
              >
                {tab.num} // {tab.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 bg-crt-panel leading-relaxed">
          {/* TAB 1: WHAT IS THIS? */}
          {activeTab === 'basics' && (
            <div className="space-y-4">
              <div className="border border-crt-phosphor/60 bg-crt-phosphor/10 p-3.5 space-y-1.5">
                <div className="text-xs font-bold text-crt-phosphor">
                  &gt; TAKE A DEEP BREATH — YOU CAN&apos;T BREAK ANYTHING!
                </div>
                <p className="text-crt-body">
                  Everything here runs <strong>100% locally in your browser with play money</strong>. Zero real crypto, zero real money, zero risk. And whenever an important moment arrives, <strong>the game automatically pauses</strong> so you never get rushed.
                </p>
              </div>

              <div>
                <h3 className="text-sm font-bold text-crt-cyan mb-2">
                  THE UNDERLYING TECH IN 4 SIMPLE IDEAS
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  <div className="border border-crt-border bg-crt-canvas p-3 space-y-1">
                    <div className="font-bold text-crt-phosphor">
                      1. ETHEREUM = A SHARED GLOBAL NOTEBOOK
                    </div>
                    <p className="text-crt-body">
                      Instead of one bank owning a ledger of transactions, thousands of independent computers around the world each keep an identical copy and agree on every new page (<strong>block</strong>) added to it.
                    </p>
                  </div>

                  <div className="border border-crt-border bg-crt-canvas p-3 space-y-1">
                    <div className="font-bold text-crt-phosphor">
                      2. YOU ARE A VALIDATOR (32 ETH DEPOSIT)
                    </div>
                    <p className="text-crt-body">
                      You lock up a <strong>32 ETH</strong> security deposit (your <strong>stake</strong>) to join the jury. Your steady day job is <strong>Attesting</strong> (voting on new blocks). Every so often, you get picked to <strong>Propose</strong> (write) a new block for bonus pay!
                    </p>
                  </div>

                  <div className="border border-crt-border bg-crt-canvas p-3 space-y-1">
                    <div className="font-bold text-crt-phosphor">
                      3. SLOTS, EPOCHS &amp; FINALITY (THE CLOCK)
                    </div>
                    <p className="text-crt-body">
                      Each <strong>Slot</strong> is a 12-second tick. Every <strong>8 Slots</strong> completes an <strong>Epoch</strong> (&ldquo;pay period&rdquo; — sped up from 32 slots on real Mainnet so gameplay moves fast!). Once 2/3 of validators agree across epochs, history is <strong>Finalized</strong> (locked in stone).
                    </p>
                  </div>

                  <div className="border border-crt-border bg-crt-canvas p-3 space-y-1">
                    <div className="font-bold text-crt-amber">
                      4. GOOD WORK PAYS — CHEATING GETS SLASHED
                    </div>
                    <p className="text-crt-body">
                      Showing up earns steady interest (<strong>APR</strong>). Going offline briefly only costs tiny pennies. <strong>Cheating</strong> — signing two contradictory blocks or votes at once — triggers <strong>Slashing</strong>: you lose stake and get kicked out!
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: SCREEN TOUR */}
          {activeTab === 'screen' && (
            <div className="space-y-4">
              <p className="text-crt-body">
                The screen looks dense at first, but it is just <strong>4 simple panels</strong> working together. You can safely ignore the math box on the bottom-right until you&apos;re curious!
              </p>

              {/* Mini Visual Wireframe Map */}
              <div className="border border-crt-border bg-crt-canvas p-3 space-y-2">
                <div className="border border-crt-cyan/60 bg-crt-cyan/5 px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-crt-cyan">
                    [1] TOP BAR — MODES, CLOCK &amp; PLAYBACK
                  </span>
                  <span className="text-[11px] text-crt-bodyDim">
                    Switch Campaign/Endless/Sandbox • Hit AUTO-PILOT or STEP +1 • Toggle 1x/2x/4x &amp; CRT
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-2">
                  <div className="md:col-span-3 border border-crt-phosphor/60 bg-crt-phosphor/5 p-2.5 space-y-1">
                    <div className="font-bold text-crt-phosphor">
                      [2] LEFT: YOUR VITALS
                    </div>
                    <ul className="space-y-1 text-[11px] text-crt-body">
                      <li>• <strong>ETH Balance &amp; Tier (EB)</strong></li>
                      <li>• <strong>Protocol Health &amp; APR</strong></li>
                      <li>• <strong>Server Vitals:</strong> Client, Disk %, PeerDAS, Slashing Shield</li>
                      <li>• <strong>MISSION_OBJECTIVES</strong> (your checklist to win!)</li>
                    </ul>
                  </div>

                  <div className="md:col-span-5 border border-crt-amber/70 bg-crt-amber/5 p-2.5 space-y-1">
                    <div className="font-bold text-crt-amber">
                      [3] CENTER: MAIN ACTION
                    </div>
                    <ul className="space-y-1 text-[11px] text-crt-body">
                      <li>• <strong>LIVE_FORK_TREE:</strong> Blocks flowing left → right. Click any box to inspect it.</li>
                      <li>• <strong>TACTICAL DECISIONS:</strong> Whenever drama happens, the game <strong>auto-pauses</strong> here and gives you plain-English choices <code className="text-crt-cyan">[1]–[4]</code> with Risk labels!</li>
                    </ul>
                  </div>

                  <div className="md:col-span-4 border border-crt-borderBright bg-crt-panel p-2.5 space-y-1">
                    <div className="font-bold text-crt-body">
                      [4] RIGHT: NEWS &amp; MATH
                    </div>
                    <ul className="space-y-1 text-[11px] text-crt-body">
                      <li>• <strong>Event Feed:</strong> Live ticker of rewards, penalties &amp; alerts.</li>
                      <li>• <strong>UNDER THE HOOD [SPEC MATH]:</strong> <em>Optional!</em> Press <code className="text-crt-cyan">[T]</code> to hide it anytime, or click an event to peek at the real Ethereum formulas.</li>
                    </ul>
                  </div>
                </div>
              </div>

              {/* Color Key */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                <div className="border border-crt-phosphor/60 bg-crt-canvas p-2">
                  <div className="font-bold text-crt-phosphor">■ BRIGHT GREEN</div>
                  <div className="text-crt-bodyDim">Healthy / Winning chain / Profit</div>
                </div>
                <div className="border border-crt-amber/60 bg-crt-canvas p-2">
                  <div className="font-bold text-crt-amber">■ AMBER</div>
                  <div className="text-crt-bodyDim">Warning / Late block / High risk</div>
                </div>
                <div className="border border-crt-red/60 bg-crt-canvas p-2">
                  <div className="font-bold text-crt-red">■ RED</div>
                  <div className="text-crt-bodyDim">Danger / Bad block / Slashed</div>
                </div>
                <div className="border border-crt-cyan/60 bg-crt-canvas p-2">
                  <div className="font-bold text-crt-cyan">■ CYAN UNDERLINE</div>
                  <div className="text-crt-bodyDim">Hover or click for instant explanation!</div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: FIRST 60 SECONDS */}
          {activeTab === 'play' && (
            <div className="space-y-4">
              <p className="text-crt-body">
                You don&apos;t need to memorize anything before starting. Here is the exact 5-step recipe to beat <strong>Chapter 01 // GENESIS BOOT</strong> in about a minute:
              </p>

              <ol className="space-y-2">
                {[
                  {
                    step: 'STEP 1',
                    title: 'Stay in [CAMPAIGN] mode (Chapter 01: GENESIS BOOT)',
                    detail:
                      'You start automatically at Slot 1 with a healthy 32 ETH validator and 2 ETH in your spare wallet.',
                  },
                  {
                    step: 'STEP 2',
                    title: 'Glance at > MISSION_OBJECTIVES on the bottom-left',
                    detail:
                      'Your checklist shows 3 simple goals: propose your first block, watch Finality advance, and complete 3 epochs.',
                  },
                  {
                    step: 'STEP 3',
                    title: 'Press [▶ AUTO-PILOT] (SPACE) — or [STEP +1 SLOT] (N)',
                    detail:
                      'Auto-Pilot moves time forward automatically. Step +1 lets you advance one heartbeat at a time if you want to watch closely.',
                  },
                  {
                    step: 'STEP 4',
                    title: 'At Slot 3, the game auto-pauses — Propose your first block!',
                    detail:
                      'Read the Tactical Decision box in the center. Pick option [1] (Build Local Block) for a fast, safe block, and watch your ★YOU block land on the Fork Tree!',
                  },
                  {
                    step: 'STEP 5',
                    title: 'Resume Auto-Pilot through Epoch 3 to win!',
                    detail:
                      'You’ll earn your first Mastery Badge (GENESIS_OPERATOR) and see [NEXT SCENARIO >>] to keep learning one new mechanic per chapter.',
                  },
                ].map((item) => (
                  <li
                    key={item.step}
                    className="border border-crt-border bg-crt-canvas p-3 flex items-start gap-3"
                  >
                    <span className="px-1.5 py-0.5 border border-crt-phosphor text-crt-phosphor font-bold text-[10px] shrink-0 mt-0.5">
                      {item.step}
                    </span>
                    <div>
                      <div className="font-bold text-crt-phosphor">{item.title}</div>
                      <p className="text-[11px] text-crt-body mt-0.5">{item.detail}</p>
                    </div>
                  </li>
                ))}
              </ol>

              <div className="border border-crt-cyan/60 bg-crt-cyan/10 p-3 flex flex-wrap items-center justify-between gap-2">
                <div className="text-[11px] text-crt-body">
                  <strong className="text-crt-cyan">TIP:</strong> Keep{' '}
                  <code>[12s CLOCK: OFF]</code> while learning so you always have unlimited time to read decisions!
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onStartChapterOne();
                      onClose();
                    }}
                    className="terminal-btn px-2.5 py-1 text-[11px] font-bold"
                  >
                    [LOAD CHAPTER 01]
                  </button>
                  <button
                    id="btn-guide-launch-autopilot"
                    type="button"
                    onClick={() => {
                      onClose();
                      onStartAutoPilot();
                    }}
                    className="terminal-btn-primary px-3 py-1 text-[11px] font-bold"
                  >
                    [▶ CLOSE &amp; START AUTO-PILOT]
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: MODES & RULES */}
          {activeTab === 'modes' && (
            <div className="space-y-4">
              {/* 3 Game Modes */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                <div className="border border-crt-phosphor/70 bg-crt-canvas p-3 space-y-1">
                  <div className="font-bold text-crt-phosphor">1. [CAMPAIGN] ★ START HERE</div>
                  <p className="text-[11px] text-crt-body">
                    8 quick story chapters (2–3 min each). Introduces one real Ethereum mechanic at a time from Beginner to Advanced, unlocking Mastery Badges.
                  </p>
                </div>
                <div className="border border-crt-cyan/60 bg-crt-canvas p-3 space-y-1">
                  <div className="font-bold text-crt-cyan">2. [ENDLESS] IRONMAN FLEET</div>
                  <p className="text-[11px] text-crt-body">
                    Manage up to 5 validators indefinitely against surprise storms. Balance high <strong>APR</strong> with <strong>Protocol Health</strong> and climb your local leaderboard.
                  </p>
                </div>
                <div className="border border-crt-amber/70 bg-crt-canvas p-3 space-y-1">
                  <div className="font-bold text-crt-amber">3. [SANDBOX] ATTACK LAB</div>
                  <p className="text-[11px] text-crt-body">
                    Zero guardrails! Push all the red buttons: trigger Double Votes, slide Correlated Slashing (1%–35%), knock peers offline, and watch Ethereum respond.
                  </p>
                </div>
              </div>

              {/* 8 Chapters Roadmap */}
              <div className="border border-crt-border bg-crt-canvas p-3 space-y-2">
                <div className="font-bold text-crt-phosphor">
                  &gt; WHAT TO EXPECT IN THE 8 CAMPAIGN CHAPTERS
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                  {CAMPAIGN_SCENARIOS.map((sc) => (
                    <div
                      key={sc.id}
                      className="border border-crt-border/70 bg-crt-panel px-2.5 py-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-crt-phosphor">
                          {sc.number} // {sc.title}
                        </span>
                        <span
                          className={`text-[9px] font-bold ${
                            sc.difficulty === 'BEGINNER'
                              ? 'text-crt-phosphor'
                              : sc.difficulty === 'INTERMEDIATE'
                              ? 'text-crt-cyan'
                              : 'text-crt-amber'
                          }`}
                        >
                          {sc.difficulty}
                        </span>
                      </div>
                      <p className="text-[10px] text-crt-bodyDim mt-0.5">{sc.learningGoal}</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* 5 Golden Survival Rules */}
              <div className="border border-crt-border bg-crt-canvas p-3 space-y-1.5">
                <div className="font-bold text-crt-cyan">
                  &gt; 5 GOLDEN RULES TO SURVIVE &amp; HAVE FUN
                </div>
                <ul className="space-y-1 text-[11px] text-crt-body">
                  <li>
                    <strong className="text-crt-phosphor">1. Offline is cheap; double-signing is fatal.</strong> Missing a few slots costs pennies. Never run two copies of your validator key at once!
                  </li>
                  <li>
                    <strong className="text-crt-phosphor">2. 4.0 seconds is the magic deadline.</strong> Blocks published before 4.0s earn Proposer Boost; waiting too long risks getting orphaned.
                  </li>
                  <li>
                    <strong className="text-crt-phosphor">3. Don&apos;t run with the 58% crowd.</strong> Open <strong>Node Ops ([M])</strong> to switch off any amber <code>[58%!]</code> supermajority client.
                  </li>
                  <li>
                    <strong className="text-crt-phosphor">4. Watch Disk % and Mission Objectives.</strong> Prune your NVMe disk before 100%, keep <code>SLASHING_PROT_DB</code> ARMED.
                  </li>
                  <li>
                    <strong className="text-crt-phosphor">5. Losing is part of the fun!</strong> Every defeat opens a Post-Mortem showing the exact rule that got you — hit <code>[RETRY]</code> and beat it!
                  </li>
                </ul>
              </div>
            </div>
          )}

          {/* TAB 5: JARGON DECODER */}
          {activeTab === 'jargon' && (
            <div className="space-y-3">
              <p className="text-crt-body">
                Spot a weird word on the screen? Here&apos;s the plain-English translation — or click any card&apos;s{' '}
                <span className="text-crt-cyan">[FIELD MANUAL →]</span> button for real-world analogies and deeper detail.
              </p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {JARGON_DECODER.map((item) => (
                  <div
                    key={item.screenLabel}
                    className="border border-crt-border bg-crt-canvas p-2.5 flex flex-col justify-between gap-1.5"
                  >
                    <div>
                      <div className="font-bold text-crt-phosphor text-[11px]">
                        {item.screenLabel}
                      </div>
                      <p className="text-[11px] text-crt-body mt-0.5">{item.plainEnglish}</p>
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenManual(item.termId);
                        }}
                        className="text-[10px] text-crt-cyan hover:text-crt-phosphor underline underline-offset-2"
                      >
                        [FIELD MANUAL →]
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer Navigation */}
        <div className="px-4 py-2.5 border-t border-crt-border bg-crt-panelAlt flex flex-wrap items-center justify-between gap-2">
          <div className="text-[11px] text-crt-bodyDim">
            STEP {currentIdx + 1} / {GUIDE_TABS.length} • Press{' '}
            <code className="text-crt-phosphor">[G]</code> anytime to reopen this guide
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!hasPrev}
              onClick={() => hasPrev && setActiveTab(GUIDE_TABS[currentIdx - 1].id)}
              className="terminal-btn px-2.5 py-1 text-xs font-bold"
            >
              [← PREV]
            </button>
            {hasNext ? (
              <button
                type="button"
                onClick={() => setActiveTab(GUIDE_TABS[currentIdx + 1].id)}
                className="terminal-btn-primary px-3 py-1 text-xs font-bold"
              >
                [NEXT →]
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="terminal-btn-primary px-3 py-1 text-xs font-bold"
              >
                [▶ READY TO PLAY!]
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
