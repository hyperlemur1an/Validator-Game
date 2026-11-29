#!/usr/bin/env node
/**
 * Cross-platform One-Click Launcher for Validator Life (Windows / macOS / Linux)
 * - Auto-creates .env.local if missing
 * - Auto-installs dependencies on first run
 * - Auto-builds once for fast startup
 * - Starts server strictly bound to 127.0.0.1:3000 with NEXT_TELEMETRY_DISABLED=1
 * - Automatically opens the player's web browser
 */

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const HOST = '127.0.0.1';
const PORT = 3000;
const URL = `http://${HOST}:${PORT}`;

const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';

const CHILD_ENV = {
  ...process.env,
  NEXT_TELEMETRY_DISABLED: '1',
  STORAGE_MODE: 'local',
  LOCAL_DB_PATH: './data/validator-life.db',
  HOSTNAME: HOST,
  PORT: String(PORT),
};

function banner(lines) {
  console.log('');
  console.log('==========================================================');
  for (const line of lines) {
    console.log(`  ${line}`);
  }
  console.log('==========================================================');
  console.log('');
}

function checkNodeVersion() {
  const major = Number(process.versions.node.split('.')[0]);
  if (!Number.isFinite(major) || major < 20) {
    banner([
      'Node.js 20 or newer is required to run Validator Life.',
      `Detected version: v${process.versions.node}`,
      'Download the free LTS installer from https://nodejs.org',
      'Then double-click the launcher again!',
    ]);
    process.exit(1);
  }
}

function ensureEnvFile() {
  const envLocal = path.join(ROOT, '.env.local');
  const envExample = path.join(ROOT, '.env.example');
  if (!fs.existsSync(envLocal)) {
    if (fs.existsSync(envExample)) {
      fs.copyFileSync(envExample, envLocal);
    } else {
      fs.writeFileSync(
        envLocal,
        'NEXT_TELEMETRY_DISABLED=1\nSTORAGE_MODE=local\nLOCAL_DB_PATH=./data/validator-life.db\nHOSTNAME=127.0.0.1\nPORT=3000\n',
        'utf-8'
      );
    }
    console.log('[OK] Created local-only configuration (.env.local)');
  }
}

function checkServerListening() {
  return new Promise((resolve) => {
    const req = http.get(URL, { timeout: 800 }, (res) => {
      res.resume();
      resolve(res.statusCode !== undefined && res.statusCode < 500);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

function openBrowser(targetUrl) {
  if (process.env.NO_OPEN_BROWSER === '1') return;
  try {
    if (process.platform === 'darwin') {
      spawn('open', [targetUrl], { detached: true, stdio: 'ignore' }).unref();
    } else if (process.platform === 'win32') {
      spawn('cmd', ['/c', 'start', '', targetUrl], {
        detached: true,
        stdio: 'ignore',
      }).unref();
    } else {
      spawn('xdg-open', [targetUrl], { detached: true, stdio: 'ignore' }).unref();
    }
  } catch {
    // Player can still open the URL shown in the terminal window
  }
}

function runSyncOrExit(cmd, args, label) {
  console.log(`\n[SETUP] ${label}...`);
  const res = spawnSync(cmd, args, {
    cwd: ROOT,
    env: CHILD_ENV,
    stdio: 'inherit',
    shell: isWin,
  });
  if (res.status !== 0) {
    banner([
      `Setup step failed: ${label}`,
      'Make sure you have internet access ONLY for first-time npm install.',
      'Once installed, Validator Life runs 100% offline.',
    ]);
    process.exit(res.status ?? 1);
  }
}

function ensureDependencies() {
  const nextBin = path.join(ROOT, 'node_modules', 'next', 'dist', 'bin', 'next');
  if (!fs.existsSync(nextBin)) {
    banner([
      'WELCOME TO VALIDATOR LIFE!',
      'First-time setup: installing local game files...',
      'This only happens once (~30-60 seconds).',
    ]);
    runSyncOrExit(npmCmd, ['install'], 'Installing packages');
  }

  // Verify better-sqlite3 native binding is built (handles npm 12+ allowScripts)
  const probe = spawnSync(
    process.execPath,
    ['-e', "const D = require('better-sqlite3'); new D(':memory:').close();"],
    { cwd: ROOT, stdio: 'pipe' }
  );
  if (probe.status !== 0) {
    console.log('[SETUP] Building local SQLite database driver...');
    spawnSync(npmCmd, ['install-scripts', 'approve', 'better-sqlite3', 'esbuild'], {
      cwd: ROOT,
      env: CHILD_ENV,
      stdio: 'inherit',
      shell: isWin,
    });
    runSyncOrExit(
      npmCmd,
      ['rebuild', 'better-sqlite3', 'esbuild'],
      'Building local SQLite driver'
    );
  }
}

function ensureBuild() {
  const buildId = path.join(ROOT, '.next', 'BUILD_ID');
  const nextBin = path.join(ROOT, 'node_modules', 'next', 'dist', 'bin', 'next');
  if (!fs.existsSync(buildId)) {
    runSyncOrExit(
      process.execPath,
      [nextBin, 'build'],
      'Preparing Validator Life for fast local launch (first time only)'
    );
  }
}

async function main() {
  checkNodeVersion();
  ensureEnvFile();

  // If already running locally, just pop open the browser cleanly!
  if (await checkServerListening()) {
    banner([
      'VALIDATOR LIFE IS ALREADY RUNNING!',
      `Opening your browser to: ${URL}`,
    ]);
    openBrowser(URL);
    return;
  }

  ensureDependencies();

  const useDev = process.argv.includes('--dev');
  const nextBin = path.join(ROOT, 'node_modules', 'next', 'dist', 'bin', 'next');

  if (!useDev) {
    ensureBuild();
  }

  const modeArg = useDev ? 'dev' : 'start';
  console.log(`\n[LAUNCH] Starting local server on ${URL} ...`);

  const server = spawn(
    process.execPath,
    [nextBin, modeArg, '-H', HOST, '-p', String(PORT)],
    {
      cwd: ROOT,
      env: CHILD_ENV,
      stdio: 'inherit',
    }
  );

  // Wait until local server responds, then launch browser automatically
  const deadline = Date.now() + 45_000;
  let opened = false;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) break;
    if (await checkServerListening()) {
      banner([
        'VALIDATOR LIFE IS LIVE! (100% LOCAL-ONLY)',
        `Opening your browser to: ${URL}`,
        '',
        'Keep this window open while playing.',
        'Close this window (or press Ctrl+C) when done.',
      ]);
      openBrowser(URL);
      opened = true;
      break;
    }
    await new Promise((r) => setTimeout(r, 350));
  }

  if (!opened && server.exitCode === null) {
    console.log(`\nServer is still starting — open ${URL} in your browser.`);
  }

  const shutdown = () => {
    server.kill('SIGTERM');
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  server.on('exit', (code) => {
    process.exit(code ?? 0);
  });
}

main().catch((err) => {
  console.error('Launcher error:', err);
  process.exit(1);
});
