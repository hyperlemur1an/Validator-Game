/**
 * DORMANT Neon Serverless Postgres + Neon Auth Adapter Blueprint
 *
 * STRICTLY DISABLED while `STORAGE_MODE=local` is active.
 * Zero network drivers (`@neondatabase/serverless`) are imported or initialized unless
 * an operator explicitly opts into cloud persistence by migrating to Neon.
 *
 * ============================================================================
 * FUTURE MIGRATION WIRING GUIDE (1-Adapter Swap):
 * ============================================================================
 * 1. Install packages:
 *      npm install @neondatabase/serverless
 * 2. Mirror `src/db/schema.ts` using `pgTable` from `drizzle-orm/pg-core`
 *    (same column names: profiles, scenario_progress, endless_runs, replays, badges).
 * 3. Configure `.env.local`:
 *      STORAGE_MODE=neon
 *      DATABASE_URL=postgresql://user:pass@ep-xxx.neon.tech/validator_life?sslmode=require
 *      NEON_AUTH_PROJECT_ID=...
 *      NEON_AUTH_SECRET_KEY=...
 * 4. Replace each `throw new Error(...)` below with Drizzle `drizzle-orm/neon-http` queries:
 *      import { neon } from '@neondatabase/serverless';
 *      import { drizzle } from 'drizzle-orm/neon-http';
 *      const sql = neon(process.env.DATABASE_URL!);
 *      const db = drizzle(sql, { schema: pgSchema });
 * ============================================================================
 */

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

function assertNeonEnabled(): never {
  const mode = (process.env.STORAGE_MODE ?? 'local').trim().toLowerCase();
  if (mode !== 'neon') {
    throw new Error(
      'SECURITY GUARD: NeonStorageAdapterStub cannot be invoked while STORAGE_MODE=local. Zero outbound connections permitted.'
    );
  }
  if (!process.env.DATABASE_URL) {
    throw new Error(
      'Neon adapter selected (STORAGE_MODE=neon) but DATABASE_URL is not configured. See wiring comments in src/db/adapters/neon-stub.ts.'
    );
  }
  throw new Error(
    'NeonStorageAdapterStub is a dormant blueprint. Wire @neondatabase/serverless + drizzle-orm/neon-http before enabling STORAGE_MODE=neon.'
  );
}

export class NeonStorageAdapterStub implements StorageAdapter {
  public readonly mode = 'neon' as const;

  constructor() {
    const mode = (process.env.STORAGE_MODE ?? 'local').trim().toLowerCase();
    if (mode !== 'neon') {
      throw new Error(
        'SECURITY GUARD: Refusing to instantiate NeonStorageAdapterStub when STORAGE_MODE !== "neon".'
      );
    }
  }

  public async getOrProvisionDefaultProfile(): Promise<ProfileRecord> {
    assertNeonEnabled();
  }
  public async listProfiles(): Promise<ProfileRecord[]> {
    assertNeonEnabled();
  }
  public async getProfileById(_id: string): Promise<ProfileRecord | null> {
    assertNeonEnabled();
  }
  public async createProfile(_handle: string): Promise<ProfileRecord> {
    assertNeonEnabled();
  }
  public async updatePreferences(
    _profileId: string,
    _patch: Partial<OperatorPreferences>
  ): Promise<ProfileRecord> {
    assertNeonEnabled();
  }
  public async getScenarioProgress(_profileId: string): Promise<ScenarioProgressRecord[]> {
    assertNeonEnabled();
  }
  public async recordScenarioAttempt(_params: {
    profileId: string;
    scenarioId: string;
    completed: boolean;
    aprBps: number;
    healthScore: number;
  }): Promise<ScenarioProgressRecord> {
    assertNeonEnabled();
  }
  public async recordEndlessRun(_params: {
    profileId: string;
    epochsSurvived: number;
    finalBalanceGwei: string;
    aprBps: number;
    healthScore: number;
    slashed: boolean;
  }): Promise<EndlessRunRecord> {
    assertNeonEnabled();
  }
  public async getEndlessLeaderboard(_limit?: number): Promise<EndlessRunRecord[]> {
    assertNeonEnabled();
  }
  public async saveReplay(_params: {
    profileId: string;
    mode: string;
    title: string;
    summary: Record<string, unknown>;
    events: unknown[];
  }): Promise<ReplayRecord> {
    assertNeonEnabled();
  }
  public async listReplays(_profileId: string, _limit?: number): Promise<ReplayRecord[]> {
    assertNeonEnabled();
  }
  public async getReplayById(_id: string): Promise<ReplayRecord | null> {
    assertNeonEnabled();
  }
  public async deleteReplay(_id: string): Promise<boolean> {
    assertNeonEnabled();
  }
  public async unlockBadge(_profileId: string, _badgeCode: string): Promise<BadgeRecord> {
    assertNeonEnabled();
  }
  public async listBadges(_profileId: string): Promise<BadgeRecord[]> {
    assertNeonEnabled();
  }
}

export class NeonAuthAdapterStub implements AuthAdapter {
  public readonly mode = 'neon' as const;

  constructor() {
    const mode = (process.env.STORAGE_MODE ?? 'local').trim().toLowerCase();
    if (mode !== 'neon') {
      throw new Error(
        'SECURITY GUARD: Refusing to instantiate NeonAuthAdapterStub when STORAGE_MODE !== "neon".'
      );
    }
  }

  public async getCurrentOperator(_requestedProfileId?: string | null): Promise<ProfileRecord> {
    assertNeonEnabled();
  }
  public async switchLocalOperator(_profileId: string): Promise<ProfileRecord | null> {
    assertNeonEnabled();
  }
  public async createLocalOperator(_handle: string): Promise<ProfileRecord> {
    assertNeonEnabled();
  }
}
