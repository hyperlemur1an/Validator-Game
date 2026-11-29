/**
 * Shared Drizzle ORM Schema for Validator Life (Local SQLite primary, Neon Postgres compatible structure).
 * BigInt balances are stored as canonical decimal strings (`finalBalanceGwei`) so SQLite & Postgres
 * preserve exact Gwei precision without IEEE-754 float truncation.
 */

import { integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const profiles = sqliteTable('profiles', {
  id: text('id').primaryKey(),
  handle: text('handle').notNull().unique(),
  createdAt: integer('created_at').notNull(),
  preferencesJson: text('preferences_json').notNull().default('{}'),
});

export const scenarioProgress = sqliteTable(
  'scenario_progress',
  {
    id: text('id').primaryKey(),
    profileId: text('profile_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    scenarioId: text('scenario_id').notNull(),
    completed: integer('completed', { mode: 'boolean' }).notNull().default(false),
    bestAprBps: integer('best_apr_bps').notNull().default(0),
    bestHealthScore: integer('best_health_score').notNull().default(0),
    attempts: integer('attempts').notNull().default(0),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('idx_scenario_profile_unique').on(table.profileId, table.scenarioId),
  ]
);

export const endlessRuns = sqliteTable('endless_runs', {
  id: text('id').primaryKey(),
  profileId: text('profile_id')
    .notNull()
    .references(() => profiles.id, { onDelete: 'cascade' }),
  epochsSurvived: integer('epochs_survived').notNull(),
  finalBalanceGwei: text('final_balance_gwei').notNull(),
  aprBps: integer('apr_bps').notNull(),
  healthScore: integer('health_score').notNull(),
  slashed: integer('slashed', { mode: 'boolean' }).notNull().default(false),
  createdAt: integer('created_at').notNull(),
});

export const replays = sqliteTable('replays', {
  id: text('id').primaryKey(),
  profileId: text('profile_id')
    .notNull()
    .references(() => profiles.id, { onDelete: 'cascade' }),
  mode: text('mode').notNull(),
  title: text('title').notNull(),
  summaryJson: text('summary_json').notNull(),
  eventsJson: text('events_json').notNull(),
  createdAt: integer('created_at').notNull(),
});

export const badges = sqliteTable(
  'badges',
  {
    id: text('id').primaryKey(),
    profileId: text('profile_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    badgeCode: text('badge_code').notNull(),
    unlockedAt: integer('unlocked_at').notNull(),
  },
  (table) => [
    uniqueIndex('idx_badge_profile_unique').on(table.profileId, table.badgeCode),
  ]
);

export type ProfileRow = typeof profiles.$inferSelect;
export type ScenarioProgressRow = typeof scenarioProgress.$inferSelect;
export type EndlessRunRow = typeof endlessRuns.$inferSelect;
export type ReplayRow = typeof replays.$inferSelect;
export type BadgeRow = typeof badges.$inferSelect;
