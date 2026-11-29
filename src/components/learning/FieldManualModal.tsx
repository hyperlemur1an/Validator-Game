'use client';

import React, { useMemo, useState } from 'react';
import {
  GLOSSARY_LIST,
  getGlossaryTerm,
  type GlossaryLevel,
} from '@/glossary/terms';

interface FieldManualModalProps {
  isOpen: boolean;
  initialTermId?: string | null;
  onClose: () => void;
}

export function FieldManualModal({
  isOpen,
  initialTermId,
  onClose,
}: FieldManualModalProps) {
  const [query, setQuery] = useState('');
  const [levelFilter, setLevelFilter] = useState<'ALL' | GlossaryLevel>('ALL');
  const [selectedId, setSelectedId] = useState<string>(
    initialTermId ?? GLOSSARY_LIST[0].id
  );

  React.useEffect(() => {
    if (initialTermId) {
      setSelectedId(initialTermId);
    }
  }, [initialTermId]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return GLOSSARY_LIST.filter((term) => {
      if (levelFilter !== 'ALL' && term.level !== levelFilter) return false;
      if (!q) return true;
      return (
        term.title.toLowerCase().includes(q) ||
        term.shortLabel.toLowerCase().includes(q) ||
        term.whatItIs.toLowerCase().includes(q) ||
        term.analogy.toLowerCase().includes(q) ||
        term.specRef.toLowerCase().includes(q)
      );
    });
  }, [query, levelFilter]);

  if (!isOpen) return null;

  const activeTerm =
    getGlossaryTerm(selectedId) ?? filtered[0] ?? GLOSSARY_LIST[0];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Ethereum Validator Field Manual"
      className="fixed inset-0 z-[80] bg-black/80 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[85vh] terminal-panel border-crt-phosphor shadow-phosphor flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="terminal-panel-header px-4 py-2.5 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-crt-phosphor phosphor-text">
              [?] ETHEREUM VALIDATOR FIELD MANUAL // PECTRA + FUSAKA SPEC GUIDE
            </h2>
            <p className="text-[11px] text-crt-bodyDim">
              Plain-English protocol explanations, real-world analogies, and exact consensus formulas
            </p>
          </div>
          <button
            id="btn-close-manual"
            type="button"
            onClick={onClose}
            className="terminal-btn px-2.5 py-1 text-xs"
          >
            [ESC] CLOSE
          </button>
        </div>

        {/* Search & Difficulty Filter */}
        <div className="px-4 py-2.5 border-b border-crt-border bg-crt-canvas flex flex-wrap items-center gap-2">
          <input
            id="input-manual-search"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="> SEARCH TERMS (e.g. hysteresis, slashing, peerdas, 0x02, ghost)..."
            className="flex-1 min-w-[220px] bg-crt-panel border border-crt-border px-3 py-1.5 text-xs text-crt-phosphor placeholder:text-crt-muted focus:border-crt-phosphor focus:outline-none"
          />
          <div className="flex items-center gap-1">
            {(['ALL', 'BEGINNER', 'INTERMEDIATE', 'ADVANCED'] as const).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setLevelFilter(lvl)}
                className={`px-2 py-1 text-[11px] ${
                  levelFilter === lvl ? 'terminal-btn-primary' : 'terminal-btn'
                }`}
              >
                {lvl}
              </button>
            ))}
          </div>
        </div>

        {/* Two-column index + detailed reader */}
        <div className="flex-1 grid grid-cols-1 md:grid-cols-12 min-h-0 overflow-hidden">
          <div className="md:col-span-4 border-r border-crt-border overflow-y-auto p-2 space-y-1 bg-crt-canvas">
            {filtered.length === 0 ? (
              <div className="p-3 text-xs text-crt-muted">
                No matching glossary entries.
              </div>
            ) : (
              filtered.map((item) => {
                const isSelected = item.id === activeTerm.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className={`w-full text-left px-2.5 py-2 border text-xs transition-colors ${
                      isSelected
                        ? 'border-crt-phosphor bg-crt-phosphor/15 text-crt-phosphor'
                        : 'border-transparent hover:border-crt-border text-crt-body hover:bg-crt-panel'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold truncate">{item.shortLabel}</span>
                      <span className="text-[9px] text-crt-bodyDim shrink-0">
                        {item.level}
                      </span>
                    </div>
                    <div className="text-[10px] text-crt-bodyDim truncate mt-0.5">
                      {item.title}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <div className="md:col-span-8 overflow-y-auto p-5 space-y-4 bg-crt-panel">
            <div className="border-b border-crt-border pb-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-bold text-crt-cyan">
                  {activeTerm.title}
                </h3>
                <span className="px-2 py-0.5 text-[11px] border border-crt-phosphor text-crt-phosphor">
                  {activeTerm.level}
                </span>
              </div>
              <div className="mt-1 text-xs text-crt-bodyDim">
                CONSENSUS SPEC REF: <code className="text-crt-phosphor">{activeTerm.specRef}</code>
              </div>
            </div>

            <div className="border border-crt-border bg-crt-canvas p-3">
              <div className="text-[11px] font-bold text-crt-phosphor mb-1">
                &gt; WHAT IT IS (PLAIN ENGLISH)
              </div>
              <p className="text-xs leading-relaxed text-crt-body">
                {activeTerm.whatItIs}
              </p>
            </div>

            <div className="border border-crt-border bg-crt-canvas p-3">
              <div className="text-[11px] font-bold text-crt-cyan mb-1">
                &gt; REAL-WORLD ANALOGY
              </div>
              <p className="text-xs leading-relaxed text-crt-body">
                {activeTerm.analogy}
              </p>
            </div>

            <div className="border border-crt-border bg-crt-canvas p-3">
              <div className="text-[11px] font-bold text-crt-amber mb-1">
                &gt; GAMEPLAY &amp; MAINNET IMPACT
              </div>
              <p className="text-xs leading-relaxed text-crt-body">
                {activeTerm.gameplayImpact}
              </p>
            </div>

            {activeTerm.relatedTerms.length > 0 && (
              <div>
                <div className="text-[11px] font-bold text-crt-bodyDim mb-1.5">
                  &gt; CROSS-LINKED CONCEPTS
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {activeTerm.relatedTerms.map((relId) => {
                    const rel = getGlossaryTerm(relId);
                    if (!rel) return null;
                    return (
                      <button
                        key={relId}
                        type="button"
                        onClick={() => setSelectedId(relId)}
                        className="px-2 py-1 text-xs border border-crt-cyan/50 text-crt-cyan hover:border-crt-phosphor hover:text-crt-phosphor"
                      >
                        [{rel.shortLabel}]
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
