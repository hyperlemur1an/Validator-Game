import { NextRequest, NextResponse } from 'next/server';
import { getAuthAdapter, getStorageAdapter } from '@/db/storage';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const profileId = request.nextUrl.searchParams.get('profileId');
    const storage = getStorageAdapter();
    const auth = getAuthAdapter();
    const profile = await auth.getCurrentOperator(profileId);

    const [scenarioProgress, leaderboard, badges] = await Promise.all([
      storage.getScenarioProgress(profile.id),
      storage.getEndlessLeaderboard(20),
      storage.listBadges(profile.id),
    ]);

    return NextResponse.json({
      profileId: profile.id,
      scenarioProgress,
      leaderboard,
      badges,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to fetch runs' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      kind?: 'scenario' | 'endless' | 'badge';
      profileId?: string;
      scenarioId?: string;
      completed?: boolean;
      aprBps?: number;
      healthScore?: number;
      badgeCode?: string;
      epochsSurvived?: number;
      finalBalanceGwei?: string;
      slashed?: boolean;
    };

    const storage = getStorageAdapter();
    const auth = getAuthAdapter();
    const profile = await auth.getCurrentOperator(body.profileId);

    if (body.kind === 'scenario' && body.scenarioId) {
      const progress = await storage.recordScenarioAttempt({
        profileId: profile.id,
        scenarioId: body.scenarioId,
        completed: Boolean(body.completed),
        aprBps: Number(body.aprBps ?? 0),
        healthScore: Number(body.healthScore ?? 0),
      });

      let unlockedBadge = null;
      if (body.completed && body.badgeCode) {
        unlockedBadge = await storage.unlockBadge(profile.id, body.badgeCode);
      }

      const allProgress = await storage.getScenarioProgress(profile.id);
      const badges = await storage.listBadges(profile.id);
      return NextResponse.json({
        progress,
        unlockedBadge,
        scenarioProgress: allProgress,
        badges,
      });
    }

    if (body.kind === 'endless') {
      const run = await storage.recordEndlessRun({
        profileId: profile.id,
        epochsSurvived: Number(body.epochsSurvived ?? 0),
        finalBalanceGwei: String(body.finalBalanceGwei ?? '32000000000'),
        aprBps: Number(body.aprBps ?? 0),
        healthScore: Number(body.healthScore ?? 0),
        slashed: Boolean(body.slashed),
      });
      const leaderboard = await storage.getEndlessLeaderboard(20);
      return NextResponse.json({ run, leaderboard }, { status: 201 });
    }

    if (body.kind === 'badge' && body.badgeCode) {
      const badge = await storage.unlockBadge(profile.id, body.badgeCode);
      const badges = await storage.listBadges(profile.id);
      return NextResponse.json({ badge, badges }, { status: 201 });
    }

    return NextResponse.json({ error: 'Invalid run submission kind' }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to save run' },
      { status: 400 }
    );
  }
}
