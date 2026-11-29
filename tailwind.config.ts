import type { Config } from 'tailwindcss';

const config: Config = {
  content: [
    './src/app/**/*.{ts,tsx}',
    './src/components/**/*.{ts,tsx}',
    './src/glossary/**/*.{ts,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        crt: {
          canvas: '#040704',
          panel: '#081108',
          panelAlt: '#0B170B',
          border: '#14451E',
          borderBright: '#1E6B2E',
          phosphor: '#00FF41',
          body: '#68D882',
          bodyDim: '#39B555',
          muted: '#1E5C2B',
          amber: '#FFB000',
          red: '#FF3333',
          cyan: '#00E5FF',
        },
      },
      fontFamily: {
        mono: [
          '"JetBrains Mono"',
          '"Cascadia Code"',
          '"Fira Code"',
          'Consolas',
          '"Courier New"',
          'monospace',
        ],
      },
      boxShadow: {
        phosphor: '0 0 8px rgba(0, 255, 65, 0.25)',
        amber: '0 0 8px rgba(255, 176, 0, 0.3)',
        red: '0 0 10px rgba(255, 51, 51, 0.35)',
        cyan: '0 0 8px rgba(0, 229, 255, 0.25)',
      },
      keyframes: {
        crtBlink: {
          '0%, 49%': { opacity: '1' },
          '50%, 100%': { opacity: '0.25' },
        },
        glitchShift: {
          '0%, 100%': { transform: 'translate(0, 0)' },
          '20%': { transform: 'translate(-2px, 1px)' },
          '40%': { transform: 'translate(2px, -1px)' },
          '60%': { transform: 'translate(-1px, 0)' },
          '80%': { transform: 'translate(1px, 1px)' },
        },
        pulseGlow: {
          '0%, 100%': { boxShadow: '0 0 4px rgba(0, 255, 65, 0.2)' },
          '50%': { boxShadow: '0 0 12px rgba(0, 255, 65, 0.45)' },
        },
      },
      animation: {
        'crt-blink': 'crtBlink 1.1s steps(2, end) infinite',
        'glitch-shift': 'glitchShift 0.28s linear 2',
        'pulse-glow': 'pulseGlow 2s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};

export default config;
