/**
 * Active Local-Only SQLite Storage & Auth Adapter (`better-sqlite3` + Drizzle ORM)
 * Auto-creates `./data/validator-life.db` and migrates tables on startup.
 * Zero network I/O — 100% local filesystem persistence.
 */

import Database from 'better-sqlite3';
import { and, desc, eq } from 'drizzle-orm';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as schema from '../schema';
import type {
  AuthAdapter,
  BadgeRecord,
  EndlessRunRecord,
  OperatorPreferences,
  ProfileRecord,
  ReplayRecord,
  ScenarioProgressRecord,
  StorageAdapter,
} from '../storage';

const DEFAULT_OPERATOR_HANDLE = 'LOCAL_OPERATOR_01';

const DEFAULT_PREFS: OperatorPreferences = {
  crtEnabled: true,
  realtimeClock: false,
  simSpeed: 1,
};

function parsePreferences(raw: string): OperatorPreferences {
  try {
    const parsed = JSON.parse(raw) as Partial<OperatorPreferences>;
    return {
      crtEnabled: parsed.crtEnabled ?? DEFAULT_PREFS.crtEnabled,
      realtimeClock: parsed.realtimeClock ?? DEFAULT_PREFS.realtimeClock,
      simSpeed:
        parsed.simSpeed === 1 || parsed.simSpeed === 2 || parsed.simSpeed === 4
          ? parsed.simSpeed
          : 1,
      activeProfileId: parsed.activeProfileId,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export class LocalSqliteStorageAdapter implements StorageAdapter {
  public readonly mode = 'local' as const;
  private sqlite: Database.Database;
  private db: BetterSQLite3Database<typeof schema>;

  constructor(dbPath: string = './data/validator-life.db') {
    const resolved = dbPath === ':memory:' ? ':memory:' : path.resolve(process.cwd(), dbPath);
    if (resolved !== ':memory:') {
      fs.mkdirSync(path.dirname(resolved), { recursive: true });
    }

    this.sqlite = new Database(resolved);
    this.sqlite.pragma('journal_mode = WAL');
    this.sqlite.pragma('foreign_keys = ON');
    this.bootstrapTables();
    this.db = drizzle(this.sqlite, { schema });
  }

  private bootstrapTables(): void {
    this.sqlite.exec(`
      CREATE TABLE IF NOT EXISTS profiles (
        id TEXT PRIMARY KEY NOT NULL,
        handle TEXT NOT NULL UNIQUE,
        created_at INTEGER NOT NULL,
        preferences_json TEXT NOT NULL DEFAULT '{}'
      );

      CREATE TABLE IF NOT EXISTS scenario_progress (
        id TEXT PRIMARY KEY NOT NULL,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        scenario_id TEXT NOT NULL,
        completed INTEGER NOT NULL DEFAULT 0,
        best_apr_bps INTEGER NOT NULL DEFAULT 0,
        best_health_score INTEGER NOT NULL DEFAULT 0,
        attempts INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_scenario_profile_unique
        ON scenario_progress(profile_id, scenario_id);

      CREATE TABLE IF NOT EXISTS endless_runs (
        id TEXT PRIMARY KEY NOT NULL,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        epochs_survived INTEGER NOT NULL,
        final_balance_gwei TEXT NOT NULL,
        apr_bps INTEGER NOT NULL,
        health_score INTEGER NOT NULL,
        slashed INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS replays (
        id TEXT PRIMARY KEY NOT NULL,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        mode TEXT NOT NULL,
        title TEXT NOT NULL,
        summary_json TEXT NOT NULL,
        events_json TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS badges (
        id TEXT PRIMARY KEY NOT NULL,
        profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        badge_code TEXT NOT NULL,
        unlocked_at INTEGER NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_badge_profile_unique
        ON badges(profile_id, badge_code);
    `);
  }

  private mapProfile(row: schema.ProfileRow): ProfileRecord {
    return {
      id: row.id,
      handle: row.handle,
      createdAt: row.createdAt,
      preferences: parsePreferences(row.preferencesJson),
    };
  }

  public async getOrProvisionDefaultProfile(): Promise<ProfileRecord> {
    const existing = this.db
      .select()
      .from(schema.profiles)
      .where(eq(schema.profiles.handle, DEFAULT_OPERATOR_HANDLE))
      .get();

    if (existing) {
      return this.mapProfile(existing);
    }

    const anyProfile = this.db.select().from(schema.profiles).limit(1).get();
    if (anyProfile) {
      return this.mapProfile(anyProfile);
    }

    return this.createProfile(DEFAULT_OPERATOR_HANDLE);
  }

  public async listProfiles(): Promise<ProfileRecord[]> {
    const rows = this.db
      .select()
      .from(schema.profiles)
      .orderBy(schema.profiles.createdAt)
      .all();
    return rows.map((r) => this.mapProfile(r));
  }

  public async getProfileById(id: string): Promise<ProfileRecord | null> {
    const row = this.db
      .select()
      .from(schema.profiles)
      .where(eq(schema.profiles.id, id))
      .get();
    return row ? this.mapProfile(row) : null;
  }

  public async createProfile(handle: string): Promise<ProfileRecord> {
    const cleanHandle = handle
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '_')
      .slice(0, 28);
    if (!cleanHandle) {
      throw new Error('Operator handle must contain alphanumeric characters');
    }

    const existing = this.db
      .select()
      .from(schema.profiles)
      .where(eq(schema.profiles.handle, cleanHandle))
      .get();
    if (existing) {
      return this.mapProfile(existing);
    }

    const now = Date.now();
    const id = `op_${crypto.randomUUID().slice(0, 12)}`;
    const prefsJson = JSON.stringify(DEFAULT_PREFS);

    this.db
      .insert(schema.profiles)
      .values({
        id,
        handle: cleanHandle,
        createdAt: now,
        preferencesJson: prefsJson,
      })
      .run();

    return {
      id,
      handle: cleanHandle,
      createdAt: now,
      preferences: { ...DEFAULT_PREFS },
    };
  }

  public async updatePreferences(
    profileId: string,
    patch: Partial<OperatorPreferences>
  ): Promise<ProfileRecord> {
    const existing = await this.getProfileById(profileId);
    if (!existing) {
      throw new Error(`Profile ${profileId} not found`);
    }
    const merged: OperatorPreferences = {
      ...existing.preferences,
      ...patch,
    };

    this.db
      .update(schema.profiles)
      .set({ preferencesJson: JSON.stringify(merged) })
      .where(eq(schema.profiles.id, profileId))
      .run();

    return { ...existing, preferences: merged };
  }

  public async getScenarioProgress(profileId: string): Promise<ScenarioProgressRecord[]> {
    const rows = this.db
      .select()
      .from(schema.scenarioProgress)
      .where(eq(schema.scenarioProgress.profileId, profileId))
      .all();

    return rows.map((r) => ({
      id: r.id,
      profileId: r.profileId,
      scenarioId: r.scenarioId,
      completed: Boolean(r.completed),
      bestAprBps: r.bestAprBps,
      bestHealthScore: r.bestHealthScore,
      attempts: r.attempts,
      updatedAt: r.updatedAt,
    }));
  }

  public async recordScenarioAttempt(params: {
    profileId: string;
    scenarioId: string;
    completed: boolean;
    aprBps: number;
    healthScore: number;
  }): Promise<ScenarioProgressRecord> {
    const now = Date.now();
    const existing = this.db
      .select()
      .from(schema.scenarioProgress)
      .where(
        and(
          eq(schema.scenarioProgress.profileId, params.profileId),
          eq(schema.scenarioProgress.scenarioId, params.scenarioId)
        )
      )
      .get();

    if (existing) {
      const nextCompleted = Boolean(existing.completed) || params.completed;
      const nextBestApr = Math.max(existing.bestAprBps, params.aprBps);
      const nextBestHealth = Math.max(existing.bestHealthScore, params.healthScore);
      const nextAttempts = existing.attempts + 1;

      this.db
        .update(schema.scenarioProgress)
        .set({
          completed: nextCompleted,
          bestAprBps: nextBestApr,
          bestHealthScore: nextBestHealth,
          attempts: nextAttempts,
          updatedAt: now,
        })
        .where(eq(schema.scenarioProgress.id, existing.id))
        .run();

      return {
        id: existing.id,
        profileId: params.profileId,
        scenarioId: params.scenarioId,
        completed: nextCompleted,
        bestAprBps: nextBestApr,
        bestHealthScore: nextBestHealth,
        attempts: nextAttempts,
        updatedAt: now,
      };
    }

    const id = `sp_${crypto.randomUUID().slice(0, 12)}`;
    this.db
      .insert(schema.scenarioProgress)
      .values({
        id,
        profileId: params.profileId,
        scenarioId: params.scenarioId,
        completed: params.completed,
        bestAprBps: params.aprBps,
        bestHealthScore: params.healthScore,
        attempts: 1,
        updatedAt: now,
      })
      .run();

    return {
      id,
      profileId: params.profileId,
      scenarioId: params.scenarioId,
      completed: params.completed,
      bestAprBps: params.aprBps,
      bestHealthScore: params.healthScore,
      attempts: 1,
      updatedAt: now,
    };
  }

  public async recordEndlessRun(params: {
    profileId: string;
    epochsSurvived: number;
    finalBalanceGwei: string;
    aprBps: number;
    healthScore: number;
    slashed: boolean;
  }): Promise<EndlessRunRecord> {
    const id = `run_${crypto.randomUUID().slice(0, 12)}`;
    const createdAt = Date.now();
    this.db
      .insert(schema.endlessRuns)
      .values({
        id,
        profileId: params.profileId,
        epochsSurvived: params.epochsSurvived,
        finalBalanceGwei: params.finalBalanceGwei,
        aprBps: params.aprBps,
        healthScore: params.healthScore,
        slashed: params.slashed,
        createdAt,
      })
      .run();

    const profile = await this.getProfileById(params.profileId);
    return {
      id,
      profileId: params.profileId,
      handle: profile?.handle,
      epochsSurvived: params.epochsSurvived,
      finalBalanceGwei: params.finalBalanceGwei,
      aprBps: params.aprBps,
      healthScore: params.healthScore,
      slashed: params.slashed,
      createdAt,
    };
  }

  public async getEndlessLeaderboard(limit: number = 15): Promise<EndlessRunRecord[]> {
    const rows = this.db
      .select({
        run: schema.endlessRuns,
        handle: schema.profiles.handle,
      })
      .from(schema.endlessRuns)
      .innerJoin(schema.profiles, eq(schema.endlessRuns.profileId, schema.profiles.id))
      .orderBy(desc(schema.endlessRuns.healthScore), desc(schema.endlessRuns.epochsSurvived))
      .limit(limit)
      .all();

    return rows.map((r) => ({
      id: r.run.id,
      profileId: r.run.profileId,
      handle: r.handle,
      epochsSurvived: r.run.epochsSurvived,
      finalBalanceGwei: r.run.finalBalanceGwei,
      aprBps: r.run.aprBps,
      healthScore: r.run.healthScore,
      slashed: Boolean(r.run.slashed),
      createdAt: r.run.createdAt,
    }));
  }

  public async saveReplay(params: {
    profileId: string;
    mode: string;
    title: string;
    summary: Record<string, unknown>;
    events: unknown[];
  }): Promise<ReplayRecord> {
    const id = `rep_${crypto.randomUUID().slice(0, 12)}`;
    const createdAt = Date.now();
    this.db
      .insert(schema.replays)
      .values({
        id,
        profileId: params.profileId,
        mode: params.mode,
        title: params.title,
        summaryJson: JSON.stringify(params.summary),
        eventsJson: JSON.stringify(params.events),
        createdAt,
      })
      .run();

    return {
      id,
      profileId: params.profileId,
      mode: params.mode,
      title: params.title,
      summary: params.summary,
      events: params.events,
      createdAt,
    };
  }

  public async listReplays(profileId: string, limit: number = 25): Promise<ReplayRecord[]> {
    const rows = this.db
      .select()
      .from(schema.replays)
      .where(eq(schema.replays.profileId, profileId))
      .orderBy(desc(schema.replays.createdAt))
      .limit(limit)
      .all();

    return rows.map((r) => ({
      id: r.id,
      profileId: r.profileId,
      mode: r.mode,
      title: r.title,
      summary: JSON.parse(r.summaryJson) as Record<string, unknown>,
      events: JSON.parse(r.eventsJson) as unknown[],
      createdAt: r.createdAt,
    }));
  }

  public async getReplayById(id: string): Promise<ReplayRecord | null> {
    const row = this.db
      .select()
      .from(schema.replays)
      .where(eq(schema.replays.id, id))
      .get();
    if (!row) return null;

    return {
      id: row.id,
      profileId: row.profileId,
      mode: row.mode,
      title: row.title,
      summary: JSON.parse(row.summaryJson) as Record<string, unknown>,
      events: JSON.parse(row.eventsJson) as unknown[],
      createdAt: row.createdAt,
    };
  }

  public async deleteReplay(id: string): Promise<boolean> {
    const res = this.db
      .delete(schema.replays)
      .where(eq(schema.replays.id, id))
      .run();
    return res.changes > 0;
  }

  public async unlockBadge(profileId: string, badgeCode: string): Promise<BadgeRecord> {
    const existing = this.db
      .select()
      .from(schema.badges)
      .where(
        and(
          eq(schema.badges.profileId, profileId),
          eq(schema.badges.badgeCode, badgeCode)
        )
      )
      .get();
    if (existing) {
      return {
        id: existing.id,
        profileId: existing.profileId,
        badgeCode: existing.badgeCode,
        unlockedAt: existing.unlockedAt,
      };
    }

    const id = `bdg_${crypto.randomUUID().slice(0, 12)}`;
    const unlockedAt = Date.now();
    this.db
      .insert(schema.badges)
      .values({ id, profileId, badgeCode, unlockedAt })
      .run();

    return { id, profileId, badgeCode, unlockedAt };
  }

  public async listBadges(profileId: string): Promise<BadgeRecord[]> {
    const rows = this.db
      .select()
      .from(schema.badges)
      .where(eq(schema.badges.profileId, profileId))
      .orderBy(desc(schema.badges.unlockedAt))
      .all();

    return rows.map((r) => ({
      id: r.id,
      profileId: r.profileId,
      badgeCode: r.badgeCode,
      unlockedAt: r.unlockedAt,
    }));
  }

  public close(): void {
    this.sqlite.close();
  }
}

export class LocalAuthAdapter implements AuthAdapter {
  public readonly mode = 'local' as const;
  private storage: StorageAdapter;

  constructor(storage: StorageAdapter) {
    this.storage = storage;
  }

  public async getCurrentOperator(
    requestedProfileId?: string | null
  ): Promise<ProfileRecord> {
    if (requestedProfileId) {
      const found = await this.storage.getProfileById(requestedProfileId);
      if (found) return found;
    }
    return this.storage.getOrProvisionDefaultProfile();
  }

  public async switchLocalOperator(profileId: string): Promise<ProfileRecord | null> {
    return this.storage.getProfileById(profileId);
  }

  public async createLocalOperator(handle: string): Promise<ProfileRecord> {
    return this.storage.createProfile(handle);
  }
}
