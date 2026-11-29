'use client';

import React, { useState } from 'react';
import {
  formatSignedGweiToEth,
  type EventFeedItem,
  type SpecTraceEntry,
} from '@/engine';
import { TermTooltip } from '../learning/TermTooltip';

interface SpecTraceDrawerProps {
  eventFeed: EventFeedItem[];
  allTraces: SpecTraceEntry[];
  drawerExpanded: boolean;
  onToggleDrawer: () => void;
  onOpenManual: (termId: string) => void;
}

export function SpecTraceDrawer({
  eventFeed,
  allTraces,
  drawerExpanded,
  onToggleDrawer,
  onOpenManual,
}: SpecTraceDrawerProps) {
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);

  const selectedEvent =
    eventFeed.find((e) => e.id === selectedEventId) ??
    eventFeed.find((e) => e.traces.length > 0) ??
    null;

  const activeTraces =
    selectedEvent && selectedEvent.traces.length > 0
      ? selectedEvent.traces
      : allTraces.slice(0, 4);

  return (
    <aside className="terminal-panel flex flex-col h-full min-h-0 overflow-hidden text-xs">
      {/* Top Event Feed Header */}
      <div className="terminal-panel-header px-3 py-2 flex items-center justify-between">
        <span className="font-bold text-crt-phosphor tracking-wider">
          &gt; CONSENSUS_EVENT_FEED
        </span>
        <span className="text-[10px] text-crt-bodyDim">
          CLICK ANY ENTRY FOR SPEC MATH
        </span>
      </div>

      {/* Reverse-Chronological Feed */}
      <div className="flex-1 overflow-y-auto divide-y divide-crt-border/50 bg-crt-canvas">
        {eventFeed.length === 0 ? (
          <div className="p-3 text-crt-muted">Awaiting first slot event...</div>
        ) : (
          eventFeed.map((evt) => {
            const isSelected = selectedEvent?.id === evt.id;
            const sevColor =
              evt.severity === 'CRITICAL'
                ? 'text-crt-red'
                : evt.severity === 'WARNING'
                ? 'text-crt-amber'
                : evt.severity === 'SUCCESS'
                ? 'text-crt-phosphor'
                : 'text-crt-body';

            return (
              <button
                key={evt.id}
                type="button"
                data-event-feed-item={evt.id}
                onClick={() => {
                  setSelectedEventId(evt.id);
                  if (!drawerExpanded) onToggleDrawer();
                }}
                className={`w-full text-left px-3 py-2 transition-colors ${
                  isSelected
                    ? 'bg-crt-phosphor/10 border-l-2 border-l-crt-phosphor'
                    : 'hover:bg-crt-panel'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] text-crt-bodyDim font-bold">
                    [{evt.timestampLabel}]
                  </span>
                  <div className="flex items-center gap-1.5">
                    {evt.deltaGwei !== undefined && evt.deltaGwei !== 0n && (
                      <span
                        className={`text-[11px] font-bold ${
                          evt.deltaGwei > 0n ? 'text-crt-phosphor' : 'text-crt-red'
                        }`}
                      >
                        {formatSignedGweiToEth(evt.deltaGwei, 6)}
                      </span>
                    )}
                    {evt.traces.length > 0 && (
                      <span className="text-[9px] px-1 border border-crt-cyan/50 text-crt-cyan">
                        MATH:{evt.traces.length}
                      </span>
                    )}
                  </div>
                </div>
                <div className={`font-bold text-[11px] mt-0.5 ${sevColor}`}>
                  {evt.title}
                </div>
                <p className="text-[11px] text-crt-bodyDim leading-snug mt-0.5">
                  {evt.detail}
                </p>
              </button>
            );
          })
        )}
      </div>

      {/* Collapsible UNDER THE HOOD [SPEC MATH] Drawer */}
      <div className="border-t border-crt-phosphor/60 bg-crt-panel">
        <button
          id="btn-toggle-spec-trace"
          type="button"
          onClick={onToggleDrawer}
          className="w-full px-3 py-2 flex items-center justify-between text-left bg-crt-panelAlt hover:bg-crt-phosphor/10 transition-colors"
        >
          <span className="font-bold text-crt-cyan tracking-wide">
            {drawerExpanded ? '▼' : '▲'} UNDER THE HOOD [SPEC MATH]
          </span>
          <span className="text-[10px] text-crt-bodyDim">
            {allTraces.length} TRACE(S)
          </span>
        </button>

        {drawerExpanded && (
          <div
            data-spec-trace-panel="open"
            className="max-h-72 overflow-y-auto p-3 space-y-2.5 border-t border-crt-border bg-[#050c06]"
          >
            {activeTraces.length === 0 ? (
              <div className="text-[11px] text-crt-bodyDim">
                Step a slot or complete an epoch to inspect exact Ethereum consensus-spec BigInt formulas.
              </div>
            ) : (
              activeTraces.map((trace) => (
                <div
                  key={trace.id}
                  className="border border-crt-border bg-crt-canvas p-2.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <code className="text-[11px] font-bold text-crt-phosphor">
                      {trace.specFunction}
                    </code>
                    <span className="px-1.5 py-0.5 text-[9px] border border-crt-border text-crt-cyan">
                      {trace.category}
                    </span>
                  </div>

                  <div className="bg-crt-panel border border-crt-border/80 px-2 py-1.5 text-[10px] text-crt-phosphor break-words leading-relaxed">
                    {trace.formulaText}
                  </div>

                  <p className="text-[11px] text-crt-body leading-relaxed">
                    {trace.beginnerSummary}
                  </p>

                  {trace.mainnetNote && (
                    <div className="text-[10px] text-crt-bodyDim border-t border-crt-border/40 pt-1">
                      <TermTooltip term="epoch" onOpenManual={onOpenManual}>
                        MAINNET NOTE
                      </TermTooltip>
                      : {trace.mainnetNote}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
