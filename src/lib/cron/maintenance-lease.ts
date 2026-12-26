import crypto from 'node:crypto';
import type { Pool } from 'pg';

export const MAINTENANCE_LOCK_KEY = 'cron:maintenance:lease';

export interface MaintenanceLease {
  bucketKey: string;
  ownerToken: number;
  updatedAt: string;
}

/**
 * Atomically acquires the distributed maintenance lease in PostgreSQL `auth_rate_limits`.
 * Uses a unique cryptographic 31-bit ownership token (`hit_count`) and server `updated_at`
 * so a stalled worker whose lease expired can never release another worker's active lease.
 * Fully compatible with PgBouncer transaction pooling (single-statement atomic SQL).
 */
export async function acquireMaintenanceLease(
  pool: Pool,
  bucketKey: string = MAINTENANCE_LOCK_KEY,
  ttlSeconds: number = 300
): Promise<MaintenanceLease | null> {
  const ownerToken = crypto.randomInt(1, 2_147_483_647);
  const safeTtl = Math.max(1, Math.floor(ttlSeconds));

  const res = await pool.query<{
    bucket_key: string;
    hit_count: number;
    updated_at_text: string;
  }>(
    `INSERT INTO public.auth_rate_limits (bucket_key, hit_count, window_expires_at, updated_at)
     VALUES ($1, $2, NOW() + ($3 || ' seconds')::interval, NOW())
     ON CONFLICT (bucket_key) DO UPDATE SET
       hit_count = EXCLUDED.hit_count,
       window_expires_at = NOW() + ($3 || ' seconds')::interval,
       updated_at = NOW()
     WHERE public.auth_rate_limits.window_expires_at <= NOW()
     RETURNING bucket_key, hit_count, updated_at::text AS updated_at_text;`,
    [bucketKey, ownerToken, String(safeTtl)]
  );

  if (res.rows.length === 0) {
    return null;
  }

  const row = res.rows[0];
  return {
    bucketKey: row.bucket_key,
    ownerToken: Number(row.hit_count),
    updatedAt: row.updated_at_text,
  };
}

/**
 * Releases the maintenance lease only if the caller still owns it (`ownerToken` + `updatedAt`).
 * Returns true if this worker's lease was deleted, false if it had already expired or been
 * taken over by another worker.
 */
export async function releaseMaintenanceLease(
  pool: Pool,
  lease: MaintenanceLease
): Promise<boolean> {
  const res = await pool.query(
    `DELETE FROM public.auth_rate_limits
     WHERE bucket_key = $1 AND hit_count = $2 AND updated_at = $3::timestamptz;`,
    [lease.bucketKey, lease.ownerToken, lease.updatedAt]
  );
  return (res.rowCount || 0) > 0;
}
