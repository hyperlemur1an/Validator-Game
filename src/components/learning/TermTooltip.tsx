'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getGlossaryTerm } from '@/glossary/terms';

interface TermTooltipProps {
  term: string;
  children?: React.ReactNode;
  onOpenManual?: (termId: string) => void;
  className?: string;
}

export function TermTooltip({
  term,
  children,
  onOpenManual,
  className = '',
}: TermTooltipProps) {
  const entry = getGlossaryTerm(term);
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; above: boolean }>({
    top: 0,
    left: 0,
    above: false,
  });
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const computePosition = () => {
    const el = triggerRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const cardWidth = 340;
    const estimatedHeight = 250;
    const spaceBelow = window.innerHeight - rect.bottom;
    const above = spaceBelow < estimatedHeight && rect.top > estimatedHeight;
    const left = Math.max(
      12,
      Math.min(rect.left, window.innerWidth - cardWidth - 12)
    );
    const top = above ? Math.max(12, rect.top - 8) : rect.bottom + 8;
    setCoords({ top, left, above });
  };

  const openPopover = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    computePosition();
    setOpen(true);
  };

  const scheduleClose = () => {
    if (pinned) return;
    closeTimer.current = setTimeout(() => setOpen(false), 140);
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPinned(false);
        setOpen(false);
      }
    };
    const onClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current &&
        !triggerRef.current.contains(target) &&
        cardRef.current &&
        !cardRef.current.contains(target)
      ) {
        setPinned(false);
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onClickOutside);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onClickOutside);
    };
  }, [open]);

  if (!entry) {
    return <span className={className}>{children ?? term}</span>;
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-term-tooltip={term}
        onMouseEnter={openPopover}
        onMouseLeave={scheduleClose}
        onClick={(e) => {
          e.stopPropagation();
          computePosition();
          if (pinned && open) {
            setPinned(false);
            setOpen(false);
          } else {
            setPinned(true);
            setOpen(true);
          }
        }}
        className={`inline-flex items-baseline gap-0.5 text-crt-cyan underline decoration-dotted underline-offset-4 hover:text-crt-phosphor hover:decoration-crt-phosphor cursor-help focus:outline-none ${className}`}
      >
        {children ?? entry.shortLabel}
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={cardRef}
            role="tooltip"
            data-tooltip-card={term}
            onMouseEnter={() => {
              if (closeTimer.current) clearTimeout(closeTimer.current);
            }}
            onMouseLeave={scheduleClose}
            style={{
              position: 'fixed',
              left: `${coords.left}px`,
              top: `${coords.top}px`,
              transform: coords.above ? 'translateY(-100%)' : 'none',
              width: '340px',
              maxWidth: 'calc(100vw - 24px)',
            }}
            className="z-[90] border border-crt-cyan bg-[#050c08] p-3 text-left text-xs shadow-cyan font-mono"
          >
            <div className="flex items-start justify-between gap-2 border-b border-crt-border pb-1.5 mb-2">
              <div>
                <div className="text-crt-cyan font-bold tracking-wide">
                  {entry.title}
                </div>
                <div className="text-[10px] text-crt-bodyDim mt-0.5">
                  SPEC: {entry.specRef}
                </div>
              </div>
              <span className="px-1.5 py-0.5 text-[10px] border border-crt-border text-crt-phosphor shrink-0">
                {entry.level}
              </span>
            </div>

            <div className="space-y-2 leading-relaxed">
              <div>
                <div className="text-[10px] font-bold text-crt-phosphor tracking-wider">
                  &gt; WHAT IT IS
                </div>
                <p className="text-crt-body mt-0.5">{entry.whatItIs}</p>
              </div>
              <div>
                <div className="text-[10px] font-bold text-crt-cyan tracking-wider">
                  &gt; REAL-WORLD ANALOGY
                </div>
                <p className="text-crt-body mt-0.5">{entry.analogy}</p>
              </div>
              <div>
                <div className="text-[10px] font-bold text-crt-amber tracking-wider">
                  &gt; GAMEPLAY IMPACT
                </div>
                <p className="text-crt-body mt-0.5">{entry.gameplayImpact}</p>
              </div>
            </div>

            <div className="mt-2.5 pt-2 border-t border-crt-border flex items-center justify-between gap-2">
              {onOpenManual ? (
                <button
                  type="button"
                  onClick={() => {
                    setPinned(false);
                    setOpen(false);
                    onOpenManual(entry.id);
                  }}
                  className="text-[11px] text-crt-cyan hover:text-crt-phosphor underline"
                >
                  [OPEN IN FIELD MANUAL]
                </button>
              ) : (
                <span className="text-[10px] text-crt-muted">ESC TO CLOSE</span>
              )}
              <button
                type="button"
                onClick={() => {
                  setPinned(false);
                  setOpen(false);
                }}
                className="text-[10px] text-crt-bodyDim hover:text-crt-phosphor"
              >
                [CLOSE]
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
