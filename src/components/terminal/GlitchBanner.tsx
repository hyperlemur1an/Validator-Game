'use client';

import React from 'react';

interface GlitchBannerProps {
  severity: 'WARNING' | 'CRITICAL';
  title: string;
  subtitle: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function GlitchBanner({
  severity,
  title,
  subtitle,
  actionLabel,
  onAction,
}: GlitchBannerProps) {
  const isCritical = severity === 'CRITICAL';
  return (
    <div
      role="alert"
      className={`w-full px-3 py-2 border flex flex-wrap items-center justify-between gap-2 animate-glitch-shift ${
        isCritical
          ? 'border-crt-red bg-crt-red/15 text-crt-red shadow-red'
          : 'border-crt-amber bg-crt-amber/10 text-crt-amber shadow-amber'
      }`}
    >
      <div className="flex items-center gap-2 text-xs">
        <span className="font-bold animate-crt-blink">
          {isCritical ? '[!!! CRITICAL !!!]' : '[! ALERT !]'}
        </span>
        <span className="font-bold tracking-wide">{title}</span>
        <span className="text-crt-body hidden md:inline">— {subtitle}</span>
      </div>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className={`px-2.5 py-0.5 text-xs font-bold ${
            isCritical ? 'terminal-btn-danger' : 'terminal-btn-amber'
          }`}
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
