/**
 * StorageAdapter & AuthAdapter Contracts + Mode-Gated Factory
 *
 * Strictly enforces STORAGE_MODE=local by default so zero network database drivers
 * or external connections are ever imported or initialized in local-only mode.
 */

export interface OperatorPreferences {
  crtEnabled: boolean;
  realtimeClock: boolean;
  simSpeed: 1 | 2 | 4;
  activeProfileId?: string;
}

export interface ProfileRecord {
  id: string;
  handle: string;
  createdAt: number;
  preferences: OperatorPreferences;
}

export interface ScenarioProgressRecord {
  id: string;
  profileId: string;
  scenarioId: string;
  completed: boolean;
  bestAprBps: number;
  bestHealthScore: number;
  attempts: number;
  updatedAt: number;
}

export interface EndlessRunRecord {
  id: string;
  profileId: string;
  handle?: string;
  epochsSurvived: number;
  finalBalanceGwei: string;
  aprBps: number;
  healthScore: number;
  slashed: boolean;
  createdAt: number;
}

export interface ReplayRecord {
  id: string;
  profileId: string;
  mode: string;
  title: string;
  summary: Record<string, unknown>;
  events: unknown[];
  createdAt: number;
}

export interface BadgeRecord {
  id: string;
  profileId: string;
  badgeCode: string;
  unlockedAt: number;
}

export interface StorageAdapter {
  readonly mode: 'local' | 'neon';
  // Profiles
  getOrProvisionDefaultProfile(): Promise<ProfileRecord>;
  listProfiles(): Promise<ProfileRecord[]>;
  getProfileById(id: string): Promise<ProfileRecord | null>;
  createProfile(handle: string): Promise<ProfileRecord>;
  updatePreferences(
    profileId: string,
    patch: Partial<OperatorPreferences>
  ): Promise<ProfileRecord>;

  // Scenario progress
  getScenarioProgress(profileId: string): Promise<ScenarioProgressRecord[]>;
  recordScenarioAttempt(params: {
    profileId: string;
    scenarioId: string;
    completed: boolean;
    aprBps: number;
    healthScore: number;
  }): Promise<ScenarioProgressRecord>;

  // Endless runs & local leaderboard
  recordEndlessRun(params: {
    profileId: string;
    epochsSurvived: number;
    finalBalanceGwei: string;
    aprBps: number;
    healthScore: number;
    slashed: boolean;
  }): Promise<EndlessRunRecord>;
  getEndlessLeaderboard(limit?: number): Promise<EndlessRunRecord[]>;

  // Replays
  saveReplay(params: {
    profileId: string;
    mode: string;
    title: string;
    summary: Record<string, unknown>;
    events: unknown[];
  }): Promise<ReplayRecord>;
  listReplays(profileId: string, limit?: number): Promise<ReplayRecord[]>;
  getReplayById(id: string): Promise<ReplayRecord | null>;
  deleteReplay(id: string): Promise<boolean>;

  // Mastery Badges
  unlockBadge(profileId: string, badgeCode: string): Promise<BadgeRecord>;
  listBadges(profileId: string): Promise<BadgeRecord[]>;
}

export interface AuthAdapter {
  readonly mode: 'local' | 'neon';
  getCurrentOperator(requestedProfileId?: string | null): Promise<ProfileRecord>;
  switchLocalOperator(profileId: string): Promise<ProfileRecord | null>;
  createLocalOperator(handle: string): Promise<ProfileRecord>;
}

let cachedStorage: StorageAdapter | null = null;
let cachedAuth: AuthAdapter | null = null;

export function getStorageMode(): 'local' | 'neon' {
  const raw = (process.env.STORAGE_MODE ?? 'local').trim().toLowerCase();
  return raw === 'neon' ? 'neon' : 'local';
}

export function getStorageAdapter(customDbPath?: string): StorageAdapter {
  if (customDbPath) {
    // Allow isolated test databases without affecting singleton cache
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { LocalSqliteStorageAdapter } = require('./adapters/local-sqlite');
    return new LocalSqliteStorageAdapter(customDbPath);
  }

  if (cachedStorage) return cachedStorage;

  const mode = getStorageMode();
  if (mode === 'local') {
    // Dynamically require ONLY the local SQLite driver so zero network drivers load
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { LocalSqliteStorageAdapter } = require('./adapters/local-sqlite');
    cachedStorage = new LocalSqliteStorageAdapter(
      process.env.LOCAL_DB_PATH ?? './data/validator-life.db'
    );
    return cachedStorage!;
  }

  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { NeonStorageAdapterStub } = require('./adapters/neon-stub');
  cachedStorage = new NeonStorageAdapterStub();
  return cachedStorage!;
}

export function getAuthAdapter(customStorage?: StorageAdapter): AuthAdapter {
  if (customStorage) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { LocalAuthAdapter } = require('./adapters/local-sqlite');
    return new LocalAuthAdapter(customStorage);
  }

  if (cachedAuth) return cachedAuth;

  const mode = getStorageMode();
  if (mode === 'local') {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { LocalAuthAdapter } = require('./adapters/local-sqlite');
    cachedAuth = new LocalAuthAdapter(getStorageAdapter());
    return cachedAuth!;
  }

  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { NeonAuthAdapterStub } = require('./adapters/neon-stub');
  cachedAuth = new NeonAuthAdapterStub();
  return cachedAuth!;
}

export function resetAdapterCacheForTests(): void {
  cachedStorage = null;
  cachedAuth = null;
}
