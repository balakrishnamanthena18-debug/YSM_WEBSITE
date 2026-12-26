import { NextRequest, NextResponse } from 'next/server';
import { getPublishedPlacements } from '@/lib/placements/placement-queries';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const offset = Number(searchParams.get('offset') || '0');
    const limit = Number(searchParams.get('limit') || '8');

    const result = await getPublishedPlacements(
      Number.isFinite(limit) ? limit : 8,
      Number.isFinite(offset) ? offset : 0
    );

    return NextResponse.json(
      {
        items: result.items,
        total: result.total,
      },
      {
        headers: {
          'Cache-Control': 'no-store, max-age=0',
        },
      }
    );
  } catch (err) {
    console.error('Failed to fetch published placements:', err);
    return NextResponse.json({ error: 'Unable to load placement profiles.' }, { status: 500 });
  }
}
