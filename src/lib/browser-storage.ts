/**
 * Browser-Only LocalStorage Persistence Adapter (for GitHub Pages / Static Edition)
 * Runs 100% inside the browser's security sandbox — ZERO network requests, ZERO server required.
 * Mirrors the exact data contracts used by the local SQLite API routes.
 */

import type {
  BadgeRecord,
  EndlessRunRecord,
  OperatorPreferences,
  ProfileRecord,
  ReplayRecord,
  ScenarioProgressRecord,
} from '@/db/storage';

const STORAGE_KEY = 'validator_life_browser_store_v1';
const DEFAULT_HANDLE = 'LOCAL_OPERATOR_01';

const DEFAULT_PREFS: OperatorPreferences = {
  crtEnabled: true,
  realtimeClock: false,
  simSpeed: 1,
};

interface BrowserStoreData {
  profiles: ProfileRecord[];
  scenarioProgress: ScenarioProgressRecord[];
  endlessRuns: EndlessRunRecord[];
  replays: ReplayRecord[];
  badges: BadgeRecord[];
}

function makeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${rand}`;
}

function emptyStore(): BrowserStoreData {
  return {
    profiles: [],
    scenarioProgress: [],
    endlessRuns: [],
    replays: [],
    badges: [],
  };
}

function readStore(storage: Storage): BrowserStoreData {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return emptyStore();
    const parsed = JSON.parse(raw) as Partial<BrowserStoreData>;
    return {
      profiles: Array.isArray(parsed.profiles) ? parsed.profiles : [],
      scenarioProgress: Array.isArray(parsed.scenarioProgress)
        ? parsed.scenarioProgress
        : [],
      endlessRuns: Array.isArray(parsed.endlessRuns) ? parsed.endlessRuns : [],
      replays: Array.isArray(parsed.replays) ? parsed.replays : [],
      badges: Array.isArray(parsed.badges) ? parsed.badges : [],
    };
  } catch {
    return emptyStore();
  }
}

function writeStore(storage: Storage, data: BrowserStoreData): void {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Gracefully ignore quota errors in private browsing modes
  }
}

export class BrowserLocalStorageClient {
  private storage: Storage;

  constructor(storage?: Storage) {
    if (storage) {
      this.storage = storage;
    } else if (typeof window !== 'undefined' && window.localStorage) {
      this.storage = window.localStorage;
    } else {
      throw new Error('Browser localStorage is not available in this environment');
    }
  }

  private ensureDefaultProfile(data: BrowserStoreData): ProfileRecord {
    const existing =
      data.profiles.find((p) => p.handle === DEFAULT_HANDLE) ?? data.profiles[0];
    if (existing) return existing;

    const created: ProfileRecord = {
      id: makeId('op'),
      handle: DEFAULT_HANDLE,
      createdAt: Date.now(),
      preferences: { ...DEFAULT_PREFS },
    };
    data.profiles.push(created);
    writeStore(this.storage, data);
    return created;
  }

  public getProfileBundle(requestedProfileId?: string) {
    const data = readStore(this.storage);
    const active =
      (requestedProfileId
        ? data.profiles.find((p) => p.id === requestedProfileId)
        : undefined) ?? this.ensureDefaultProfile(data);

    return {
      profile: active,
      profiles: [...data.profiles].sort((a, b) => a.createdAt - b.createdAt),
      scenarioProgress: data.scenarioProgress.filter((s) => s.profileId === active.id),
      badges: data.badges
        .filter((b) => b.profileId === active.id)
        .sort((a, b) => b.unlockedAt - a.unlockedAt),
      replays: data.replays
        .filter((r) => r.profileId === active.id)
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 30),
      leaderboard: this.getLeaderboardFromData(data, 15),
    };
  }

  private getLeaderboardFromData(
    data: BrowserStoreData,
    limit: number
  ): EndlessRunRecord[] {
    const handleById = new Map(data.profiles.map((p) => [p.id, p.handle]));
    return [...data.endlessRuns]
      .sort(
        (a, b) =>
          b.healthScore - a.healthScore || b.epochsSurvived - a.epochsSurvived
      )
      .slice(0, limit)
      .map((r) => ({ ...r, handle: handleById.get(r.profileId) ?? r.profileId }));
  }

  public createProfile(handle: string): ProfileRecord {
    const clean = handle
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '_')
      .slice(0, 28);
    if (!clean) throw new Error('Handle must contain alphanumeric characters');

    const data = readStore(this.storage);
    const existing = data.profiles.find((p) => p.handle === clean);
    if (existing) return existing;

    const created: ProfileRecord = {
      id: makeId('op'),
      handle: clean,
      createdAt: Date.now(),
      preferences: { ...DEFAULT_PREFS },
    };
    data.profiles.push(created);
    writeStore(this.storage, data);
    return created;
  }

  public updatePreferences(
    profileId: string,
    patch: Partial<OperatorPreferences>
  ): ProfileRecord | null {
    const data = readStore(this.storage);
    const target = data.profiles.find((p) => p.id === profileId);
    if (!target) return null;
    target.preferences = { ...target.preferences, ...patch };
    writeStore(this.storage, data);
    return target;
  }

  public recordScenarioAttempt(params: {
    profileId: string;
    scenarioId: string;
    completed: boolean;
    aprBps: number;
    healthScore: number;
    badgeCode?: string;
  }) {
    const data = readStore(this.storage);
    const now = Date.now();
    const existing = data.scenarioProgress.find(
      (s) => s.profileId === params.profileId && s.scenarioId === params.scenarioId
    );
    if (existing) {
      existing.completed = existing.completed || params.completed;
      existing.bestAprBps = Math.max(existing.bestAprBps, params.aprBps);
      existing.bestHealthScore = Math.max(
        existing.bestHealthScore,
        params.healthScore
      );
      existing.attempts += 1;
      existing.updatedAt = now;
    } else {
      data.scenarioProgress.push({
        id: makeId('sp'),
        profileId: params.profileId,
        scenarioId: params.scenarioId,
        completed: params.completed,
        bestAprBps: params.aprBps,
        bestHealthScore: params.healthScore,
        attempts: 1,
        updatedAt: now,
      });
    }

    if (params.completed && params.badgeCode) {
      const hasBadge = data.badges.some(
        (b) => b.profileId === params.profileId && b.badgeCode === params.badgeCode
      );
      if (!hasBadge) {
        data.badges.push({
          id: makeId('bdg'),
          profileId: params.profileId,
          badgeCode: params.badgeCode,
          unlockedAt: now,
        });
      }
    }

    writeStore(this.storage, data);
    return {
      scenarioProgress: data.scenarioProgress.filter(
        (s) => s.profileId === params.profileId
      ),
      badges: data.badges
        .filter((b) => b.profileId === params.profileId)
        .sort((a, b) => b.unlockedAt - a.unlockedAt),
    };
  }

  public recordEndlessRun(params: {
    profileId: string;
    epochsSurvived: number;
    finalBalanceGwei: string;
    aprBps: number;
    healthScore: number;
    slashed: boolean;
  }) {
    const data = readStore(this.storage);
    data.endlessRuns.push({
      id: makeId('run'),
      profileId: params.profileId,
      epochsSurvived: params.epochsSurvived,
      finalBalanceGwei: params.finalBalanceGwei,
      aprBps: params.aprBps,
      healthScore: params.healthScore,
      slashed: params.slashed,
      createdAt: Date.now(),
    });
    writeStore(this.storage, data);
    return { leaderboard: this.getLeaderboardFromData(data, 20) };
  }

  public saveReplay(params: {
    profileId: string;
    mode: string;
    title: string;
    summary: Record<string, unknown>;
    events: unknown[];
  }) {
    const data = readStore(this.storage);
    const replay: ReplayRecord = {
      id: makeId('rep'),
      profileId: params.profileId,
      mode: params.mode,
      title: params.title,
      summary: params.summary,
      events: params.events,
      createdAt: Date.now(),
    };
    data.replays.push(replay);
    // Keep last 40 replays so localStorage never overflows
    if (data.replays.length > 40) {
      data.replays = data.replays
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 40);
    }
    writeStore(this.storage, data);
    return {
      replay,
      replays: data.replays
        .filter((r) => r.profileId === params.profileId)
        .sort((a, b) => b.createdAt - a.createdAt),
    };
  }

  public deleteReplay(id: string): boolean {
    const data = readStore(this.storage);
    const before = data.replays.length;
    data.replays = data.replays.filter((r) => r.id !== id);
    writeStore(this.storage, data);
    return data.replays.length < before;
  }
}

export function isStaticBrowserMode(): boolean {
  return process.env.NEXT_PUBLIC_STATIC_MODE === '1';
}
