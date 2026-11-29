import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalAuthAdapter, LocalSqliteStorageAdapter } from '../adapters/local-sqlite';
import { NeonAuthAdapterStub, NeonStorageAdapterStub } from '../adapters/neon-stub';
import { getStorageMode } from '../storage';

const tempFiles: string[] = [];

afterEach(() => {
  while (tempFiles.length > 0) {
    const f = tempFiles.pop()!;
    for (const ext of ['', '-shm', '-wal']) {
      if (fs.existsSync(f + ext)) {
        fs.unlinkSync(f + ext);
      }
    }
  }
});

describe('Local SQLite Persistence & Dormant Neon Guard', () => {
  it('auto-provisions LOCAL_OPERATOR_01 and persists profiles, scenarios, runs, badges, and replays across DB reloads', async () => {
    const dbPath = path.join(os.tmpdir(), `validator-life-test-${Date.now()}.db`);
    tempFiles.push(dbPath);

    // Boot 1
    const storage1 = new LocalSqliteStorageAdapter(dbPath);
    const auth1 = new LocalAuthAdapter(storage1);

    const defProfile = await auth1.getCurrentOperator();
    expect(defProfile.handle).toBe('LOCAL_OPERATOR_01');
    expect(defProfile.preferences.crtEnabled).toBe(true);

    const altProfile = await auth1.createLocalOperator('cypher_node_9');
    expect(altProfile.handle).toBe('CYPHER_NODE_9');

    await storage1.updatePreferences(defProfile.id, { crtEnabled: false, simSpeed: 4 });

    const sp = await storage1.recordScenarioAttempt({
      profileId: defProfile.id,
      scenarioId: 'scenario_01_genesis_boot',
      completed: true,
      aprBps: 412,
      healthScore: 94,
    });
    expect(sp.completed).toBe(true);
    expect(sp.attempts).toBe(1);

    await storage1.unlockBadge(defProfile.id, 'GENESIS_OPERATOR');
    // Duplicate badge unlock must be idempotent
    await storage1.unlockBadge(defProfile.id, 'GENESIS_OPERATOR');

    await storage1.recordEndlessRun({
      profileId: defProfile.id,
      epochsSurvived: 18,
      finalBalanceGwei: '33120500000',
      aprBps: 485,
      healthScore: 96,
      slashed: false,
    });

    const savedReplay = await storage1.saveReplay({
      profileId: defProfile.id,
      mode: 'sandbox',
      title: '35% Correlated Slashing Lab Post-Mortem',
      summary: { offense: 'DOUBLE_VOTE', wipeoutPct: 100 },
      events: [{ slot: 4, msg: 'Slashed!' }],
    });
    expect(savedReplay.id).toMatch(/^rep_/);

    storage1.close();

    // Boot 2 (simulate process restart / page reload)
    const storage2 = new LocalSqliteStorageAdapter(dbPath);
    const reloadedProfile = await storage2.getProfileById(defProfile.id);
    expect(reloadedProfile?.preferences.crtEnabled).toBe(false);
    expect(reloadedProfile?.preferences.simSpeed).toBe(4);

    const profiles = await storage2.listProfiles();
    expect(profiles).toHaveLength(2);

    const progress = await storage2.getScenarioProgress(defProfile.id);
    expect(progress).toHaveLength(1);
    expect(progress[0].bestHealthScore).toBe(94);

    const badges = await storage2.listBadges(defProfile.id);
    expect(badges).toHaveLength(1);
    expect(badges[0].badgeCode).toBe('GENESIS_OPERATOR');

    const leaderboard = await storage2.getEndlessLeaderboard(10);
    expect(leaderboard).toHaveLength(1);
    expect(leaderboard[0].finalBalanceGwei).toBe('33120500000');

    const replays = await storage2.listReplays(defProfile.id);
    expect(replays).toHaveLength(1);
    expect(replays[0].title).toBe('35% Correlated Slashing Lab Post-Mortem');
    expect(replays[0].summary).toEqual({ offense: 'DOUBLE_VOTE', wipeoutPct: 100 });

    storage2.close();
  });

  it('strictly blocks Neon stub instantiation while STORAGE_MODE=local', () => {
    const prev = process.env.STORAGE_MODE;
    process.env.STORAGE_MODE = 'local';
    try {
      expect(getStorageMode()).toBe('local');
      expect(() => new NeonStorageAdapterStub()).toThrow(/SECURITY GUARD/);
      expect(() => new NeonAuthAdapterStub()).toThrow(/SECURITY GUARD/);
    } finally {
      if (prev === undefined) delete process.env.STORAGE_MODE;
      else process.env.STORAGE_MODE = prev;
    }
  });
});
