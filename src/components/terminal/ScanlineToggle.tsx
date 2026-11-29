'use client';

import React from 'react';

interface ScanlineToggleProps {
  enabled: boolean;
  onToggle: () => void;
}

export function ScanlineToggle({ enabled, onToggle }: ScanlineToggleProps) {
  return (
    <button
      id="btn-toggle-crt"
      type="button"
      onClick={onToggle}
      title="Toggle retro CRT scanline & phosphor glow overlay"
      className={`px-2 py-1 text-xs font-mono tracking-wider transition-colors ${
        enabled
          ? 'terminal-btn-primary phosphor-text'
          : 'terminal-btn text-crt-bodyDim'
      }`}
    >
      [CRT: {enabled ? 'ON' : 'OFF'}]
    </button>
  );
}
