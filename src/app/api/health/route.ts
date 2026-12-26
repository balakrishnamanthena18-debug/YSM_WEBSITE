import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth/session';
import { getPool } from '@/lib/db/postgres';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const HEALTH_DB_TIMEOUT_MS = 2500;

async function checkDatabaseConnectivity(): Promise<{ ok: boolean; latencyMs: number }> {
  const pool = getPool();
  if (!pool) {
    return { ok: false, latencyMs: 0 };
  }

  const started = Date.now();
  let timer: NodeJS.Timeout | null = null;
  try {
    await Promise.race([
      pool.query('SELECT 1;'),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('DB_HEALTH_TIMEOUT')), HEALTH_DB_TIMEOUT_MS);
      }),
    ]);
    return { ok: true, latencyMs: Date.now() - started };
  } catch {
    return { ok: false, latencyMs: Date.now() - started };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function GET(req: NextRequest) {
  const started = Date.now();
  const dbCheck = await checkDatabaseConnectivity();
  const wantDiagnostics = req.nextUrl.searchParams.get('diagnostics') === '1';

  const basePayload = {
    status: dbCheck.ok ? 'ok' : 'degraded',
    timestamp: new Date().toISOString(),
    responseTimeMs: Date.now() - started,
    checks: {
      app: 'up',
      database: dbCheck.ok ? 'up' : 'down',
    },
  };

  if (!wantDiagnostics) {
    return NextResponse.json(basePayload, {
      status: dbCheck.ok ? 200 : 503,
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  const session = await getSession();
  if (!session || session.user.role !== 'admin') {
    return NextResponse.json(
      { error: 'Administrator authentication required for diagnostics.' },
      { status: session ? 403 : 401, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const pool = getPool();
  if (!pool || !dbCheck.ok) {
    return NextResponse.json(
      { ...basePayload, diagnostics: { database: 'unavailable' } },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  try {
    const [sizeRes, queueRes, rateRes, resetRes] = await Promise.all([
      pool.query<{ bytes: string }>('SELECT pg_database_size(current_database())::bigint AS bytes;'),
      pool.query<{ pending: number; dead_letter: number }>(
        `SELECT
           COUNT(*) FILTER (WHERE status IN ('pending','processing'))::int AS pending,
           COUNT(*) FILTER (WHERE status = 'dead_letter')::int AS dead_letter
         FROM public.storage_cleanup_queue;`
      ),
      pool.query<{ expired: number }>(
        `SELECT COUNT(*)::int AS expired FROM public.auth_rate_limits WHERE window_expires_at <= NOW();`
      ),
      pool.query<{ expired: number }>(
        `SELECT COUNT(*)::int AS expired FROM public.password_reset_tokens WHERE expires_at < NOW() - interval '7 days';`
      ),
    ]);

    return NextResponse.json(
      {
        ...basePayload,
        responseTimeMs: Date.now() - started,
        diagnostics: {
          dbLatencyMs: dbCheck.latencyMs,
          dbSizeBytes: Number(sizeRes.rows[0]?.bytes || 0),
          storageCleanupQueue: queueRes.rows[0] || { pending: 0, dead_letter: 0 },
          expiredRateLimitBuckets: Number(rateRes.rows[0]?.expired || 0),
          expiredResetTokens: Number(resetRes.rows[0]?.expired || 0),
        },
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json(
      { ...basePayload, diagnostics: { error: 'Partial diagnostics unavailable.' } },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
