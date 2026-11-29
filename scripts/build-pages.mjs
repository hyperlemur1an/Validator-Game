#!/usr/bin/env node
/**
 * Build a 100% static, browser-only edition of Validator Life for GitHub Pages.
 * - Zero server routes, zero backend, zero outbound network traffic.
 * - All consensus math runs locally inside the player's browser sandbox.
 * - Progress & replays save privately in browser localStorage.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const apiDir = path.join(ROOT, 'src', 'app', 'api');
const stashDir = path.join(ROOT, '.api-routes-stash');
const outDir = path.join(ROOT, 'out');
const nextDir = path.join(ROOT, '.next');
const nextBin = path.join(ROOT, 'node_modules', 'next', 'dist', 'bin', 'next');

const basePath =
  process.env.NEXT_PUBLIC_BASE_PATH !== undefined
    ? process.env.NEXT_PUBLIC_BASE_PATH
    : '/Validator-Game';

let movedApi = false;

function restoreApiDir() {
  if (movedApi && fs.existsSync(stashDir)) {
    fs.renameSync(stashDir, apiDir);
    movedApi = false;
  }
}

process.on('SIGINT', () => {
  restoreApiDir();
  process.exit(130);
});
process.on('SIGTERM', () => {
  restoreApiDir();
  process.exit(143);
});

try {
  // Clean stale build caches so static export never sees old dynamic route manifests
  if (fs.existsSync(nextDir)) {
    fs.rmSync(nextDir, { recursive: true, force: true });
  }
  if (fs.existsSync(outDir)) {
    fs.rmSync(outDir, { recursive: true, force: true });
  }

  // Temporarily stash server-only SQLite API routes (unused in browser-only static mode)
  if (fs.existsSync(apiDir)) {
    if (fs.existsSync(stashDir)) {
      fs.rmSync(stashDir, { recursive: true, force: true });
    }
    fs.renameSync(apiDir, stashDir);
    movedApi = true;
  }

  console.log(
    `[PAGES] Building static browser-only edition (basePath="${basePath || '/'}")...`
  );

  const res = spawnSync(process.execPath, [nextBin, 'build'], {
    cwd: ROOT,
    stdio: 'inherit',
    env: {
      ...process.env,
      NEXT_TELEMETRY_DISABLED: '1',
      STATIC_EXPORT: '1',
      NEXT_PUBLIC_STATIC_MODE: '1',
      NEXT_PUBLIC_BASE_PATH: basePath,
    },
  });

  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }

  // Ensure GitHub Pages serves `_next/` directory instead of ignoring underscore folders
  fs.writeFileSync(path.join(outDir, '.nojekyll'), '', 'utf-8');
  console.log('[PAGES] Static browser-only bundle ready in ./out/');
} finally {
  restoreApiDir();
}
