import { NextRequest, NextResponse } from 'next/server';
import { getAuthAdapter, getStorageAdapter, getStorageMode } from '@/db/storage';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const profileId = request.nextUrl.searchParams.get('profileId');
    const storage = getStorageAdapter();
    const auth = getAuthAdapter();

    const activeProfile = await auth.getCurrentOperator(profileId);
    const [profiles, scenarioProgress, badges, leaderboard, replays] = await Promise.all([
      storage.listProfiles(),
      storage.getScenarioProgress(activeProfile.id),
      storage.listBadges(activeProfile.id),
      storage.getEndlessLeaderboard(10),
      storage.listReplays(activeProfile.id, 20),
    ]);

    return NextResponse.json({
      storageMode: getStorageMode(),
      profile: activeProfile,
      profiles,
      scenarioProgress,
      badges,
      leaderboard,
      replays,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to load local profile' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      action?: 'create' | 'switch' | 'preferences';
      handle?: string;
      profileId?: string;
      preferences?: {
        crtEnabled?: boolean;
        realtimeClock?: boolean;
        simSpeed?: 1 | 2 | 4;
      };
    };

    const storage = getStorageAdapter();
    const auth = getAuthAdapter();

    if (body.action === 'create' && body.handle) {
      const created = await auth.createLocalOperator(body.handle);
      const profiles = await storage.listProfiles();
      return NextResponse.json({ profile: created, profiles }, { status: 201 });
    }

    if (body.action === 'switch' && body.profileId) {
      const found = await auth.switchLocalOperator(body.profileId);
      if (!found) {
        return NextResponse.json({ error: 'Profile not found' }, { status: 404 });
      }
      const [scenarioProgress, badges, replays] = await Promise.all([
        storage.getScenarioProgress(found.id),
        storage.listBadges(found.id),
        storage.listReplays(found.id, 20),
      ]);
      return NextResponse.json({
        profile: found,
        scenarioProgress,
        badges,
        replays,
      });
    }

    if (body.action === 'preferences' && body.profileId && body.preferences) {
      const updated = await storage.updatePreferences(body.profileId, body.preferences);
      return NextResponse.json({ profile: updated });
    }

    return NextResponse.json({ error: 'Unsupported profile action' }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Profile mutation failed' },
      { status: 400 }
    );
  }
}
