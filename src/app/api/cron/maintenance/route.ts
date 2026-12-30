import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth/session';
import { requirePool } from '@/lib/db/postgres';
import { processStorageCleanupQueue } from '@/lib/db/learning-workspace';
import { sendAdminLifecycleAlertEmail } from '@/lib/email/mailer';
import { processEmailOutboxBatch } from '@/lib/email/outbox';
import { expireStaleCouponReservations } from '@/lib/payments/coupon-reservations';
import {
  acquireMaintenanceLease,
  releaseMaintenanceLease,
  type MaintenanceLease,
} from '@/lib/cron/maintenance-lease';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const BATCH_LIMIT = 500;

function verifyCronBearer(req: NextRequest): boolean {
  const configuredSecret = process.env.CRON_SECRET?.trim();
  if (!configuredSecret) return false;

  const authHeader = req.headers.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return false;
  const supplied = authHeader.slice('Bearer '.length).trim();
  if (!supplied) return false;

  const a = Buffer.from(supplied);
  const b = Buffer.from(configuredSecret);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function authorizeMaintenanceRequest(req: NextRequest): Promise<{ ok: boolean; actor: string }> {
  if (verifyCronBearer(req)) {
    return { ok: true, actor: 'vercel_cron' };
  }
  const session = await getSession();
  if (session?.user.role === 'admin') {
    return { ok: true, actor: `admin:${session.user.id}` };
  }
  return { ok: false, actor: 'unauthorized' };
}

async function runMaintenanceHandler(req: NextRequest) {
  const auth = await authorizeMaintenanceRequest(req);
  if (!auth.ok) {
    return NextResponse.json(
      { success: false, error: 'Unauthorized: Valid CRON_SECRET or admin session required.' },
      { status: 401, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const startedAt = Date.now();
  const pool = requirePool();
  let acquiredLease: MaintenanceLease | null = null;

  try {
    // PgBouncer-safe atomic lease with unique ownership token in auth_rate_limits
    acquiredLease = await acquireMaintenanceLease(pool);

    if (!acquiredLease) {
      return NextResponse.json(
        { success: false, skipped: true, reason: 'Maintenance worker already running.' },
        { status: 409, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    // 1. Bounded cleanup of expired password reset tokens (>7 days past expiry)
    const resetDel = await pool.query(
      `DELETE FROM public.password_reset_tokens
       WHERE id IN (
         SELECT id FROM public.password_reset_tokens
         WHERE expires_at < NOW() - interval '7 days'
         LIMIT $1
       );`,
      [BATCH_LIMIT]
    );

    // 2. Bounded cleanup of expired rate-limit buckets (>24 hours past expiry)
    const rateDel = await pool.query(
      `DELETE FROM public.auth_rate_limits
       WHERE bucket_key IN (
         SELECT bucket_key FROM public.auth_rate_limits
         WHERE window_expires_at <= NOW() - interval '24 hours'
         LIMIT $1
       );`,
      [BATCH_LIMIT]
    );

    // 3. Bounded cleanup of read admin notifications (>180 days old; never touches financial/enrollment/cert tables)
    const notifDel = await pool.query(
      `DELETE FROM public.admin_notifications
       WHERE id IN (
         SELECT id FROM public.admin_notifications
         WHERE is_read = TRUE AND created_at < NOW() - interval '180 days'
         LIMIT $1
       );`,
      [200]
    );

    // 4. Bounded cleanup of expired MFA challenges/email OTPs (>24 hours) and aged revoked sessions (>30 days)
    let expiredMfaChallengesDeleted = 0;
    let expiredEmailOtpsDeleted = 0;
    let revokedSessionsDeleted = 0;
    const mfaTblCheck = await pool.query<{ ch_tbl: string | null; sess_tbl: string | null; email_otp_tbl: string | null }>(
      `SELECT
         to_regclass('public.mfa_challenges') AS ch_tbl,
         to_regclass('public.user_sessions') AS sess_tbl,
         to_regclass('public.mfa_email_otps') AS email_otp_tbl;`
    );
    if (mfaTblCheck.rows[0]?.email_otp_tbl) {
      const eoDel = await pool.query(
        `DELETE FROM public.mfa_email_otps
         WHERE id IN (
           SELECT id FROM public.mfa_email_otps
           WHERE expires_at < NOW() - interval '24 hours'
           LIMIT $1
         );`,
        [BATCH_LIMIT]
      );
      expiredEmailOtpsDeleted = eoDel.rowCount || 0;
    }
    if (mfaTblCheck.rows[0]?.ch_tbl) {
      const chDel = await pool.query(
        `DELETE FROM public.mfa_challenges
         WHERE id IN (
           SELECT id FROM public.mfa_challenges
           WHERE expires_at < NOW() - interval '24 hours'
           LIMIT $1
         );`,
        [BATCH_LIMIT]
      );
      expiredMfaChallengesDeleted = chDel.rowCount || 0;
    }
    if (mfaTblCheck.rows[0]?.sess_tbl) {
      const sessDel = await pool.query(
        `DELETE FROM public.user_sessions
         WHERE id IN (
           SELECT id FROM public.user_sessions
           WHERE revoked_at IS NOT NULL AND revoked_at < NOW() - interval '30 days'
           LIMIT $1
         );`,
        [BATCH_LIMIT]
      );
      revokedSessionsDeleted = sessDel.rowCount || 0;
    }

    // 5. Retryable storage cleanup queue processing (bounded batch of 25)
    const storageCleanup = await processStorageCleanupQueue(`cron_${auth.actor}`, 25);

    // 6. Process pending/retryable transactional email outbox (bounded batch of 20)
    const outboxTblCheck = await pool.query<{ tbl: string | null }>(
      `SELECT to_regclass('public.email_outbox')::text AS tbl;`
    );
    const emailOutbox = outboxTblCheck.rows[0]?.tbl
      ? await processEmailOutboxBatch(`cron_${auth.actor}`, 20)
      : { claimed: 0, sent: 0, retried: 0, failed: 0 };

    const summary = {
      expiredResetTokensDeleted: resetDel.rowCount || 0,
      expiredRateLimitsDeleted: rateDel.rowCount || 0,
      archivedReadNotificationsDeleted: notifDel.rowCount || 0,
      expiredMfaChallengesDeleted,
      expiredEmailOtpsDeleted,
      revokedSessionsDeleted,
      storageCleanup,
      emailOutbox,
    };

    if (storageCleanup.deadLettered > 0) {
      console.error(
        JSON.stringify({
          event: 'STORAGE_CLEANUP_DEAD_LETTER_ALERT',
          actor: auth.actor,
          deadLettered: storageCleanup.deadLettered,
          timestamp: new Date().toISOString(),
        })
      );

      await sendAdminLifecycleAlertEmail({
        title: 'YSM LMS Maintenance Alert: Storage Cleanup Dead-Letter',
        summary: 'Automated storage cleanup moved item(s) to dead_letter after 10 failed attempts.',
        details: [
          `Actor: ${auth.actor}`,
          `Dead-lettered items: ${storageCleanup.deadLettered}`,
          `Deleted items: ${storageCleanup.deleted}`,
        ],
        actionLabel: 'Open Admin Settings',
        actionPath: '/admin/settings',
      }).catch(() => {});
    }

    const expiredCouponReservations = await expireStaleCouponReservations(pool, BATCH_LIMIT);

    const durationMs = Date.now() - startedAt;
    console.info(
      JSON.stringify({
        event: 'CRON_MAINTENANCE_COMPLETE',
        actor: auth.actor,
        durationMs,
        expiredCouponReservations,
        summary,
        timestamp: new Date().toISOString(),
      })
    );

    return NextResponse.json(
      { success: true, durationMs, expiredCouponReservations, summary },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unknown maintenance error';
    console.error(
      JSON.stringify({
        event: 'CRON_MAINTENANCE_FAILED',
        actor: auth.actor,
        error: msg,
        timestamp: new Date().toISOString(),
      })
    );
    return NextResponse.json(
      { success: false, error: 'Maintenance run failed.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  } finally {
    if (acquiredLease) {
      await releaseMaintenanceLease(pool, acquiredLease).catch(() => {});
    }
  }
}

export async function GET(req: NextRequest) {
  return await runMaintenanceHandler(req);
}

export async function POST(req: NextRequest) {
  return await runMaintenanceHandler(req);
}
