'use client';

import React from 'react';

interface CRTWrapperProps {
  crtEnabled: boolean;
  children: React.ReactNode;
}

export function CRTWrapper({ crtEnabled, children }: CRTWrapperProps) {
  return (
    <div
      data-crt={crtEnabled ? 'on' : 'off'}
      className={`relative min-h-screen w-full bg-crt-canvas text-crt-body ${
        crtEnabled ? 'crt-active' : ''
      }`}
    >
      {children}
      {crtEnabled && (
        <>
          <div
            aria-hidden="true"
            className="crt-scanlines fixed inset-0 z-40 pointer-events-none"
          />
          <div
            aria-hidden="true"
            className="crt-vignette fixed inset-0 z-40 pointer-events-none"
          />
        </>
      )}
    </div>
  );
}
