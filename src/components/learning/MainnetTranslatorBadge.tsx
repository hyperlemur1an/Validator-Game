'use client';

import React from 'react';
import { TermTooltip } from './TermTooltip';

interface MainnetTranslatorBadgeProps {
  onOpenManual?: (termId: string) => void;
}

export function MainnetTranslatorBadge({
  onOpenManual,
}: MainnetTranslatorBadgeProps) {
  return (
    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] border border-crt-border bg-crt-canvas text-crt-bodyDim">
      <span>MINIMAL 8s/EP</span>
      <span className="text-crt-muted">&lt;-&gt;</span>
      <TermTooltip term="epoch" onOpenManual={onOpenManual}>
        MAINNET 32s/6.4m
      </TermTooltip>
    </span>
  );
}
