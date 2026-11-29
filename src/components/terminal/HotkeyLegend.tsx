'use client';

import React from 'react';

interface HotkeyItem {
  keyLabel: string;
  label: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
}

interface HotkeyLegendProps {
  items: HotkeyItem[];
}

export function HotkeyLegend({ items }: HotkeyLegendProps) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
      {items.map((item) => (
        <button
          key={item.keyLabel + item.label}
          type="button"
          disabled={item.disabled}
          onClick={item.onClick}
          className={`px-2 py-0.5 border font-mono transition-colors ${
            item.active
              ? 'border-crt-phosphor bg-crt-phosphor/15 text-crt-phosphor'
              : 'border-crt-border bg-crt-panel text-crt-body hover:border-crt-phosphor hover:text-crt-phosphor'
          } disabled:opacity-40 disabled:cursor-not-allowed`}
        >
          <span className="text-crt-phosphor font-bold">[{item.keyLabel}]</span>{' '}
          <span>{item.label}</span>
        </button>
      ))}
    </div>
  );
}
