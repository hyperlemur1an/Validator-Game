'use client';

import React from 'react';
import { CAMPAIGN_SCENARIOS, type ScenarioDefinition } from '@/engine';
import type { ScenarioProgressRecord } from '@/db/storage';

interface CampaignSelectProps {
  activeScenarioId: string | null;
  progressList: ScenarioProgressRecord[];
  onSelectScenario: (scenario: ScenarioDefinition) => void;
}

export function CampaignSelect({
  activeScenarioId,
  progressList,
  onSelectScenario,
}: CampaignSelectProps) {
  const progressMap = new Map(progressList.map((p) => [p.scenarioId, p]));

  return (
    <section className="terminal-panel p-3 space-y-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-crt-border pb-1.5">
        <span className="font-bold text-crt-phosphor tracking-wider">
          &gt; GUIDED_CAMPAIGN // 8 PROGRESSIVE CHAPTERS
        </span>
        <span className="text-[10px] text-crt-bodyDim">
          COMPLETED:{' '}
          {progressList.filter((p) => p.completed).length}/
          {CAMPAIGN_SCENARIOS.length}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
        {CAMPAIGN_SCENARIOS.map((sc) => {
          const prog = progressMap.get(sc.id);
          const isCurrent = activeScenarioId === sc.id;
          const isDone = Boolean(prog?.completed);

          return (
            <button
              key={sc.id}
              id={`btn-scenario-${sc.number}`}
              type="button"
              onClick={() => onSelectScenario(sc)}
              className={`text-left p-2.5 border transition-colors flex flex-col justify-between gap-1.5 ${
                isCurrent
                  ? 'border-crt-phosphor bg-crt-phosphor/15 shadow-phosphor'
                  : isDone
                  ? 'border-crt-borderBright bg-crt-canvas hover:border-crt-phosphor'
                  : 'border-crt-border bg-crt-canvas hover:border-crt-borderBright'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-1 text-[10px]">
                  <span className="font-bold text-crt-cyan">
                    {sc.number} // {sc.difficulty}
                  </span>
                  <span
                    className={
                      isDone
                        ? 'text-crt-phosphor font-bold'
                        : isCurrent
                        ? 'text-crt-amber font-bold'
                        : 'text-crt-muted'
                    }
                  >
                    {isDone ? '[✓ DONE]' : isCurrent ? '[ACTIVE]' : '[PLAY]'}
                  </span>
                </div>
                <div className="font-bold text-crt-phosphor text-[11px] mt-0.5">
                  {sc.title}
                </div>
                <p className="text-[10px] text-crt-bodyDim line-clamp-2 mt-0.5 leading-snug">
                  {sc.summary}
                </p>
              </div>
              <div className="flex items-center justify-between text-[9px] text-crt-muted pt-1 border-t border-crt-border/40">
                <span>★ {sc.badgeCode}</span>
                {prog && prog.bestHealthScore > 0 && (
                  <span className="text-crt-phosphor">
                    HP:{prog.bestHealthScore}
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
