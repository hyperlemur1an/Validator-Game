import { NextRequest, NextResponse } from 'next/server';
import { getAuthAdapter, getStorageAdapter } from '@/db/storage';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const id = request.nextUrl.searchParams.get('id');
    const profileId = request.nextUrl.searchParams.get('profileId');
    const storage = getStorageAdapter();

    if (id) {
      const replay = await storage.getReplayById(id);
      if (!replay) {
        return NextResponse.json({ error: 'Replay not found' }, { status: 404 });
      }
      return NextResponse.json({ replay });
    }

    const auth = getAuthAdapter();
    const profile = await auth.getCurrentOperator(profileId);
    const replays = await storage.listReplays(profile.id, 30);
    return NextResponse.json({ replays });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to list replays' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      profileId?: string;
      mode?: string;
      title?: string;
      summary?: Record<string, unknown>;
      events?: unknown[];
    };

    if (!body.title || !body.mode) {
      return NextResponse.json(
        { error: 'Replay mode and title are required' },
        { status: 400 }
      );
    }

    const storage = getStorageAdapter();
    const auth = getAuthAdapter();
    const profile = await auth.getCurrentOperator(body.profileId);

    const replay = await storage.saveReplay({
      profileId: profile.id,
      mode: body.mode,
      title: body.title,
      summary: body.summary ?? {},
      events: Array.isArray(body.events) ? body.events : [],
    });

    const replays = await storage.listReplays(profile.id, 30);
    return NextResponse.json({ replay, replays }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to save replay' },
      { status: 400 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const id = request.nextUrl.searchParams.get('id');
    if (!id) {
      return NextResponse.json({ error: 'Replay id is required' }, { status: 400 });
    }
    const storage = getStorageAdapter();
    const deleted = await storage.deleteReplay(id);
    return NextResponse.json({ deleted });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to delete replay' },
      { status: 400 }
    );
  }
}
