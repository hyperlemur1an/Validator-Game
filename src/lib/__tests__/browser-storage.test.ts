import { describe, expect, it } from 'vitest';
import { BrowserLocalStorageClient } from '../browser-storage';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  clear() {
    this.map.clear();
  }
  getItem(key: string) {
    return this.map.get(key) ?? null;
  }
  key(index: number) {
    return Array.from(this.map.keys())[index] ?? null;
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
  setItem(key: string, value: string) {
    this.map.set(key, value);
  }
}

describe('BrowserLocalStorageClient (GitHub Pages Static Mode)', () => {
  it('auto-provisions LOCAL_OPERATOR_01 and persists scenarios, badges, leaderboard, and replays cleanly', () => {
    const mem = new MemoryStorage();
    const client = new BrowserLocalStorageClient(mem);

    const boot = client.getProfileBundle();
    expect(boot.profile.handle).toBe('LOCAL_OPERATOR_01');
    expect(boot.replays).toHaveLength(0);

    const sc = client.recordScenarioAttempt({
      profileId: boot.profile.id,
      scenarioId: 'scenario_01_genesis_boot',
      completed: true,
      aprBps: 450,
      healthScore: 95,
      badgeCode: 'GENESIS_OPERATOR',
    });
    expect(sc.badges).toHaveLength(1);
    expect(sc.badges[0].badgeCode).toBe('GENESIS_OPERATOR');

    const rep = client.saveReplay({
      profileId: boot.profile.id,
      mode: 'sandbox',
      title: 'Static 35% Slashing Replay',
      summary: { wipeoutPct: 100 },
      events: [{ title: 'Slashed' }],
    });
    expect(rep.replays).toHaveLength(1);

    // Simulate reload with fresh client reading same backing storage
    const reloaded = new BrowserLocalStorageClient(mem).getProfileBundle(boot.profile.id);
    expect(reloaded.badges).toHaveLength(1);
    expect(reloaded.replays).toHaveLength(1);
    expect(reloaded.replays[0].title).toBe('Static 35% Slashing Replay');
  });
});
