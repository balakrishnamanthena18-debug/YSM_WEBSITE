import crypto from 'node:crypto';
import type { Pool } from 'pg';
import type { EngagementCampaignKey } from '@/lib/email/templates';

export const DEFAULT_STALE_CLAIM_MS = 5 * 60 * 1000; // 5 minutes

export type ClaimAttemptResult =
  | { claimed: true; claimToken: string; migrationPending: false }
  | {
      claimed: false;
      reason: 'cooldown' | 'in_flight' | 'migration_pending';
      migrationPending: boolean;
    };

/**
 * Atomically claims the right to send (studentId, campaignKey) without holding
 * any database transaction or advisory lock open across SMTP network calls.
 * - Rejects if an accepted send exists within cooldownHours.
 * - Rejects if another worker is actively claiming (within staleClaimMs).
 * - Reclaims stale 'claiming' rows older than staleClaimMs and allows retries after 'failed'.
 */
export async function tryClaimEngagementSend(params: {
  pool: Pick<Pool, 'query'>;
  studentId: string;
  campaignKey: EngagementCampaignKey;
  cooldownHours: number;
  nowMs?: number;
  staleClaimMs?: number;
}): Promise<ClaimAttemptResult> {
  const nowMs = params.nowMs ?? Date.now();
  const staleClaimMs = params.staleClaimMs ?? DEFAULT_STALE_CLAIM_MS;
  const cooldownSince = new Date(nowMs - params.cooldownHours * 60 * 60 * 1000);
  const staleBefore = new Date(nowMs - staleClaimMs);
  const nowDate = new Date(nowMs);
  const claimToken = crypto.randomBytes(16).toString('hex');

  try {
    const res = await params.pool.query<{ claim_token: string }>(
      `INSERT INTO public.engagement_campaign_claims
         (student_id, campaign_key, claim_token, status, claimed_at, last_accepted_at)
       VALUES ($1, $2, $3, 'claiming', $4::timestamptz, NULL)
       ON CONFLICT (student_id, campaign_key) DO UPDATE SET
         claim_token = EXCLUDED.claim_token,
         status = 'claiming',
         claimed_at = EXCLUDED.claimed_at
       WHERE (public.engagement_campaign_claims.last_accepted_at IS NULL
              OR public.engagement_campaign_claims.last_accepted_at < $5::timestamptz)
         AND (public.engagement_campaign_claims.status <> 'claiming'
              OR public.engagement_campaign_claims.claimed_at < $6::timestamptz)
       RETURNING claim_token`,
      [
        params.studentId,
        params.campaignKey,
        claimToken,
        nowDate.toISOString(),
        cooldownSince.toISOString(),
        staleBefore.toISOString(),
      ]
    );

    if (res.rows.length > 0) {
      return { claimed: true, claimToken: res.rows[0].claim_token, migrationPending: false };
    }

    const existing = await params.pool.query<{ status: string }>(
      `SELECT status FROM public.engagement_campaign_claims
       WHERE student_id = $1 AND campaign_key = $2 LIMIT 1`,
      [params.studentId, params.campaignKey]
    );
    const currentStatus = existing.rows[0]?.status;
    return {
      claimed: false,
      reason: currentStatus === 'claiming' ? 'in_flight' : 'cooldown',
      migrationPending: false,
    };
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    if (code === '42P01') {
      return { claimed: false, reason: 'migration_pending', migrationPending: true };
    }
    throw err;
  }
}

/**
 * Finalizes an atomic claim after SMTP completes.
 * Only updates if claim_token matches so a stale worker can never overwrite a newer claim.
 */
export async function finalizeEngagementSend(params: {
  pool: Pick<Pool, 'query'>;
  studentId: string;
  campaignKey: EngagementCampaignKey;
  claimToken: string;
  accepted: boolean;
  nowMs?: number;
}): Promise<void> {
  const nowIso = new Date(params.nowMs ?? Date.now()).toISOString();
  if (params.accepted) {
    await params.pool.query(
      `UPDATE public.engagement_campaign_claims
       SET status = 'accepted',
           last_accepted_at = $4::timestamptz,
           claimed_at = $4::timestamptz
       WHERE student_id = $1 AND campaign_key = $2 AND claim_token = $3`,
      [params.studentId, params.campaignKey, params.claimToken, nowIso]
    );
  } else {
    await params.pool.query(
      `UPDATE public.engagement_campaign_claims
       SET status = 'failed',
           claimed_at = $4::timestamptz
       WHERE student_id = $1 AND campaign_key = $2 AND claim_token = $3`,
      [params.studentId, params.campaignKey, params.claimToken, nowIso]
    );
  }
}
