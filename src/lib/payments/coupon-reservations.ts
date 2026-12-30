import crypto from 'node:crypto';
import type { Pool, PoolClient } from 'pg';

export type CouponReservationStatus =
  | 'reserved'
  | 'consumed'
  | 'released'
  | 'expired'
  | 'restored'
  | 'conflict_captured';

export interface ReserveCouponResult {
  ok: true;
  reservationId: string;
  expiresAt: string;
  reused: boolean;
}

export interface ConsumeCouponResult {
  status: 'consumed' | 'already_consumed' | 'conflict_captured' | 'legacy_consumed';
  conflictReason?: string;
}

export interface RestoreCouponResult {
  restored: boolean;
  reason: string;
}

const DEFAULT_RESERVATION_TTL_MINUTES = 20;

function isMissingRelationOrColumn(err: unknown): boolean {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';
  return code === '42P01' || code === '42703';
}

/**
 * Authoritative capacity check & atomic reservation.
 * REFINEMENT 1: Uses public.coupons.usage_count as the single committed count
 * and counts active holds (status='reserved' AND expires_at > NOW()) separately.
 * Always locks the public.coupons row FOR UPDATE first to prevent deadlocks.
 */
export async function reserveCouponForOrder(
  client: PoolClient,
  params: {
    couponCode: string;
    orderId: string;
    userId: string;
    discountAmount: number;
  }
): Promise<ReserveCouponResult> {
  const cleanCode = params.couponCode.trim().toUpperCase();

  // Check if this order already holds a reservation (idempotent retry)
  const existingRes = await client.query<{
    id: string;
    status: CouponReservationStatus;
    expires_at: Date;
  }>(
    `SELECT id, status, expires_at
     FROM public.coupon_reservations
     WHERE order_id = $1
     LIMIT 1`,
    [params.orderId]
  );
  if (existingRes.rows[0] && existingRes.rows[0].status === 'reserved') {
    return {
      ok: true,
      reservationId: existingRes.rows[0].id,
      expiresAt: new Date(existingRes.rows[0].expires_at).toISOString(),
      reused: true,
    };
  }

  // Lock authoritative coupon row FOR UPDATE
  const coupRes = await client.query<{
    id: string;
    code: string;
    is_active: boolean;
    expires_at: Date | null;
    usage_count: number;
    max_uses: number | null;
    max_uses_per_user: number | null;
    reservation_ttl_minutes: number | null;
  }>(
    `SELECT id, code, is_active, expires_at, usage_count, max_uses,
            max_uses_per_user, reservation_ttl_minutes
     FROM public.coupons
     WHERE UPPER(code) = $1
     FOR UPDATE`,
    [cleanCode]
  );

  const coupon = coupRes.rows[0];
  if (!coupon || !coupon.is_active) {
    throw new Error('Invalid or inactive coupon code.');
  }
  if (coupon.expires_at && new Date(coupon.expires_at).getTime() <= Date.now()) {
    throw new Error('This coupon code has expired.');
  }

  // Count active non-expired reservations separately (never double-count consumed rows)
  const holdRes = await client.query<{
    global_active_holds: number;
    user_active_holds: number;
    user_consumed: number;
  }>(
    `SELECT
       COUNT(*) FILTER (WHERE status = 'reserved' AND expires_at > NOW())::int AS global_active_holds,
       COUNT(*) FILTER (WHERE user_id = $2 AND status = 'reserved' AND expires_at > NOW())::int AS user_active_holds,
       COUNT(*) FILTER (WHERE user_id = $2 AND status = 'consumed')::int AS user_consumed
     FROM public.coupon_reservations
     WHERE coupon_id = $1 AND order_id <> $3`,
    [coupon.id, params.userId, params.orderId]
  );
  const holds = holdRes.rows[0];
  const committedGlobal = Number(coupon.usage_count || 0);
  const totalGlobalUsed = committedGlobal + Number(holds?.global_active_holds || 0);

  if (coupon.max_uses !== null && totalGlobalUsed >= coupon.max_uses) {
    throw new Error('This coupon code has reached its usage limit.');
  }

  if (coupon.max_uses_per_user !== null) {
    const userTotal = Number(holds?.user_consumed || 0) + Number(holds?.user_active_holds || 0);
    if (userTotal >= coupon.max_uses_per_user) {
      throw new Error(
        `You have reached the per-student usage limit (${coupon.max_uses_per_user}) for coupon ${coupon.code}.`
      );
    }
  }

  const ttlMins =
    coupon.reservation_ttl_minutes && coupon.reservation_ttl_minutes >= 5
      ? Math.min(60, coupon.reservation_ttl_minutes)
      : DEFAULT_RESERVATION_TTL_MINUTES;

  const reservationId = `cres_${crypto.randomBytes(8).toString('hex')}`;
  const insertRes = await client.query<{ id: string; expires_at: Date }>(
    `INSERT INTO public.coupon_reservations
       (id, coupon_id, order_id, user_id, coupon_code, discount_amount, status, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, 'reserved', NOW() + make_interval(mins => $7))
     ON CONFLICT (order_id) DO UPDATE
       SET status = CASE
             WHEN public.coupon_reservations.status IN ('released', 'expired') THEN 'reserved'
             ELSE public.coupon_reservations.status
           END,
           expires_at = CASE
             WHEN public.coupon_reservations.status IN ('released', 'expired')
               THEN NOW() + make_interval(mins => $7)
             ELSE public.coupon_reservations.expires_at
           END,
           updated_at = NOW()
     RETURNING id, expires_at`,
    [
      reservationId,
      coupon.id,
      params.orderId,
      params.userId,
      coupon.code,
      Math.max(0, Number(params.discountAmount || 0)),
      ttlMins,
    ]
  );

  return {
    ok: true,
    reservationId: insertRes.rows[0].id,
    expiresAt: new Date(insertRes.rows[0].expires_at).toISOString(),
    reused: false,
  };
}

/**
 * Transitions a reservation to 'consumed' on verified payment capture.
 * REFINEMENT 2: Never throws away a captured payment! If an expired reservation
 * cannot be re-claimed due to exhausted capacity, marks 'conflict_captured' and
 * records a durable row in public.payment_reconciliation_exceptions for admin review.
 */
export async function consumeCouponReservationOnCapture(
  client: PoolClient,
  params: {
    orderId: string;
    couponCode: string;
    razorpayOrderId: string | null;
    razorpayPaymentId: string | null;
  }
): Promise<ConsumeCouponResult> {
  // Lock coupon row FOR UPDATE first
  const coupRes = await client.query<{
    id: string;
    code: string;
    usage_count: number;
    max_uses: number | null;
  }>(
    `SELECT id, code, usage_count, max_uses
     FROM public.coupons
     WHERE UPPER(code) = UPPER($1)
     FOR UPDATE`,
    [params.couponCode]
  );

  const coupon = coupRes.rows[0];
  if (!coupon) {
    return { status: 'legacy_consumed' };
  }

  let resRow: { id: string; status: CouponReservationStatus } | undefined;
  try {
    await client.query('SAVEPOINT sp_cres_lookup');
    const r = await client.query<{ id: string; status: CouponReservationStatus }>(
      `SELECT id, status FROM public.coupon_reservations WHERE order_id = $1 FOR UPDATE`,
      [params.orderId]
    );
    resRow = r.rows[0];
    await client.query('RELEASE SAVEPOINT sp_cres_lookup');
  } catch (err) {
    await client.query('ROLLBACK TO SAVEPOINT sp_cres_lookup');
    if (!isMissingRelationOrColumn(err)) throw err;
    // Legacy schema fallback before migration is applied
    const legacy = await client.query(
      `UPDATE public.coupons
       SET usage_count = usage_count + 1, updated_at = NOW()
       WHERE id = $1 AND (max_uses IS NULL OR usage_count < max_uses)
       RETURNING id`,
      [coupon.id]
    );
    if (legacy.rows.length === 0) {
      throw new Error(`Coupon ${coupon.code} usage limit has been exhausted.`);
    }
    return { status: 'legacy_consumed' };
  }

  if (resRow?.status === 'consumed') {
    return { status: 'already_consumed' };
  }

  const isActiveHold = resRow?.status === 'reserved';

  if (isActiveHold) {
    await client.query(
      `UPDATE public.coupon_reservations
       SET status = 'consumed', consumed_at = NOW(), updated_at = NOW()
       WHERE id = $1`,
      [resRow!.id]
    );
    await client.query(
      `UPDATE public.coupons SET usage_count = usage_count + 1, updated_at = NOW() WHERE id = $1`,
      [coupon.id]
    );
    return { status: 'consumed' };
  }

  // Expired / released / legacy order without reservation: check current capacity
  const holdCheck = await client.query<{ active_holds: number }>(
    `SELECT COUNT(*)::int AS active_holds
     FROM public.coupon_reservations
     WHERE coupon_id = $1 AND status = 'reserved' AND expires_at > NOW()`,
    [coupon.id]
  );
  const effectiveUsed =
    Number(coupon.usage_count || 0) + Number(holdCheck.rows[0]?.active_holds || 0);

  if (coupon.max_uses === null || effectiveUsed < coupon.max_uses) {
    if (resRow) {
      await client.query(
        `UPDATE public.coupon_reservations
         SET status = 'consumed', consumed_at = NOW(), updated_at = NOW()
         WHERE id = $1`,
        [resRow.id]
      );
    }
    await client.query(
      `UPDATE public.coupons SET usage_count = usage_count + 1, updated_at = NOW() WHERE id = $1`,
      [coupon.id]
    );
    return { status: 'consumed' };
  }

  // Capacity exhausted on late capture: NEVER discard captured payment evidence!
  const reason = `Late captured payment after reservation ${resRow?.status || 'missing'}; coupon ${coupon.code} reached max_uses (${coupon.max_uses}).`;
  if (resRow) {
    await client.query(
      `UPDATE public.coupon_reservations
       SET status = 'conflict_captured', conflict_reason = $2, updated_at = NOW()
       WHERE id = $1`,
      [resRow.id, reason]
    );
  }
  await client.query(
    `INSERT INTO public.payment_reconciliation_exceptions
       (id, order_id, razorpay_order_id, razorpay_payment_id, exception_type, status, details)
     VALUES ($1, $2, $3, $4, 'coupon_capacity_exhausted', 'open', $5)
     ON CONFLICT (order_id, exception_type) WHERE status = 'open' DO NOTHING`,
    [
      `recon_${crypto.randomBytes(8).toString('hex')}`,
      params.orderId,
      params.razorpayOrderId,
      params.razorpayPaymentId,
      reason,
    ]
  );

  return { status: 'conflict_captured', conflictReason: reason };
}

/**
 * Releases an active reservation when gateway order creation fails,
 * payment fails, or order is cancelled. Never releases a consumed reservation.
 */
export async function releaseCouponReservation(
  client: PoolClient,
  orderId: string,
  reason?: string
): Promise<boolean> {
  try {
    await client.query('SAVEPOINT sp_cres_rel');
    const res = await client.query(
      `UPDATE public.coupon_reservations
       SET status = 'released',
           released_at = NOW(),
           resolution_note = COALESCE($2, resolution_note),
           updated_at = NOW()
       WHERE order_id = $1 AND status = 'reserved'
       RETURNING id`,
      [orderId, reason || null]
    );
    await client.query('RELEASE SAVEPOINT sp_cres_rel');
    return res.rows.length > 0;
  } catch (err) {
    await client.query('ROLLBACK TO SAVEPOINT sp_cres_rel');
    if (isMissingRelationOrColumn(err)) return false;
    throw err;
  }
}

/**
 * Bounded expiry sweep for maintenance worker (/api/cron/maintenance).
 */
export async function expireStaleCouponReservations(
  pool: Pool,
  batchLimit = 500
): Promise<number> {
  try {
    const res = await pool.query(
      `UPDATE public.coupon_reservations
       SET status = 'expired', expired_at = NOW(), updated_at = NOW()
       WHERE id IN (
         SELECT id FROM public.coupon_reservations
         WHERE status = 'reserved' AND expires_at <= NOW()
         LIMIT $1
       )`,
      [batchLimit]
    );
    return res.rowCount || 0;
  } catch (err) {
    if (isMissingRelationOrColumn(err)) return 0;
    throw err;
  }
}

/**
 * REFINEMENT 3: Exactly-once coupon usage restoration on confirmed refunds.
 * - Full confirmed refund restores usage once (if restore_on_full_refund = TRUE).
 * - Partial refund does NOT restore usage unless restore_on_partial_refund = TRUE
 *   OR cumulative confirmed refunds reach the captured payment amount.
 * - Never decrements below zero.
 * - Duplicate refund events cannot restore twice.
 */
export async function restoreCouponOnRefund(
  client: PoolClient,
  params: {
    orderId: string;
    couponCode: string;
    refundId: string | null;
    cumulativeRefundedAmount: number;
    capturedPaymentAmount: number;
    isConfirmedFullRefund: boolean;
  }
): Promise<RestoreCouponResult> {
  const fullReached =
    params.isConfirmedFullRefund ||
    (params.capturedPaymentAmount > 0 &&
      params.cumulativeRefundedAmount >= params.capturedPaymentAmount - 0.01);

  const coupRes = await client.query<{
    id: string;
    restore_on_full_refund: boolean;
    restore_on_partial_refund: boolean;
  }>(
    `SELECT id, restore_on_full_refund, restore_on_partial_refund
     FROM public.coupons
     WHERE UPPER(code) = UPPER($1)
     FOR UPDATE`,
    [params.couponCode]
  );

  const coupon = coupRes.rows[0];
  if (!coupon) {
    return { restored: false, reason: 'coupon_not_found' };
  }

  const shouldRestore = fullReached
    ? coupon.restore_on_full_refund !== false
    : Boolean(coupon.restore_on_partial_refund);

  if (!shouldRestore) {
    return {
      restored: false,
      reason: fullReached ? 'restore_on_full_refund_disabled' : 'partial_refund_no_restore',
    };
  }

  try {
    await client.query('SAVEPOINT sp_cres_restore');
    const upd = await client.query(
      `UPDATE public.coupon_reservations
       SET status = 'restored',
           restored_at = NOW(),
           restored_refund_id = COALESCE($2, restored_refund_id),
           updated_at = NOW()
       WHERE order_id = $1 AND status = 'consumed'
       RETURNING id`,
      [params.orderId, params.refundId]
    );
    await client.query('RELEASE SAVEPOINT sp_cres_restore');

    if (upd.rows.length === 0) {
      return { restored: false, reason: 'already_restored_or_not_consumed' };
    }
  } catch (err) {
    await client.query('ROLLBACK TO SAVEPOINT sp_cres_restore');
    if (!isMissingRelationOrColumn(err)) throw err;
    // Legacy fallback before migration is applied
  }

  await client.query(
    `UPDATE public.coupons
     SET usage_count = GREATEST(0, usage_count - 1), updated_at = NOW()
     WHERE id = $1`,
    [coupon.id]
  );

  return { restored: true, reason: fullReached ? 'full_refund_restored' : 'partial_refund_policy_restored' };
}
