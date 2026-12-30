'use server';

import crypto from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/auth/session';
import { getPool, withTransaction } from '@/lib/db/postgres';
import { logAuditAction, refundOrder } from '@/lib/db';

function safeSecondaryAuditLog(
  adminId: string,
  action: string,
  entity: string,
  entityId: string,
  meta: Record<string, unknown>
): void {
  try {
    logAuditAction(adminId, action, entity, entityId, meta);
  } catch (err) {
    console.warn(
      `[RECON_AUDIT_WARN] Secondary audit log failed after committed ${action}:`,
      err instanceof Error ? err.message : 'Unknown error'
    );
  }
}

/**
 * Admin-only: Approve fulfillment for an open captured-payment reconciliation exception.
 * - Rejects refunded/cancelled orders before enrollment activation (Fix 1)
 * - Activates ALL courses in order_items, preserving existing progress (Fix 2)
 * - Atomically locks coupon & increments usage_count once with explicit override marker (Fix 3)
 * - Keeps primary resolution audit fields in the same transaction; secondary log cannot fail response (Fix 5)
 */
export async function approveExceptionFulfillmentAction(
  exceptionId: string,
  note: string
): Promise<{ success: boolean; message: string }> {
  const admin = await requireRole(['admin']);
  const cleanId = exceptionId.trim();
  const cleanNote = note.trim().slice(0, 900);
  if (!cleanId) return { success: false, message: 'Invalid exception ID.' };

  const pool = getPool();
  if (!pool) return { success: false, message: 'Database unavailable.' };

  try {
    const result = await withTransaction(async (client) => {
      const excRes = await client.query<{
        id: string;
        order_id: string;
        status: string;
      }>(
        `SELECT id, order_id, status
         FROM public.payment_reconciliation_exceptions
         WHERE id = $1
         FOR UPDATE`,
        [cleanId]
      );
      const exc = excRes.rows[0];
      if (!exc) return { ok: false, msg: 'Exception record not found.', overrideExceededCap: false };
      if (exc.status !== 'open') {
        return { ok: true, msg: `Exception already resolved (${exc.status}).`, overrideExceededCap: false };
      }

      const ordRes = await client.query<{
        id: string;
        user_id: string;
        course_id: string;
        delivery_type: string;
        coupon_code: string | null;
        status: string;
      }>(
        `SELECT id, user_id, course_id, delivery_type::text AS delivery_type, coupon_code, status::text AS status
         FROM public.orders
         WHERE id = $1
         FOR UPDATE`,
        [exc.order_id]
      );
      const order = ordRes.rows[0];
      if (!order) return { ok: false, msg: 'Associated order not found.', overrideExceededCap: false };

      // Fix 1: Explicit status guard — never fulfill refunded or cancelled orders
      if (order.status === 'refunded' || order.status === 'cancelled') {
        return {
          ok: false,
          msg: `Cannot approve fulfillment: order status is "${order.status}".`,
          overrideExceededCap: false,
        };
      }

      const payRes = await client.query<{ id: string }>(
        `SELECT id FROM public.payments
         WHERE order_id = $1 AND status::text = 'captured'
         LIMIT 1`,
        [order.id]
      );
      if (payRes.rows.length === 0) {
        return {
          ok: false,
          msg: 'Cannot approve fulfillment: no captured payment verified on this order.',
          overrideExceededCap: false,
        };
      }

      // Fix 3: Atomic coupon usage consistency with explicit override marking
      let overrideExceededCap = false;
      if (order.coupon_code) {
        const coupRes = await client.query<{
          id: string;
          usage_count: number;
          max_uses: number | null;
        }>(
          `SELECT id, usage_count, max_uses
           FROM public.coupons
           WHERE UPPER(code) = UPPER($1)
           FOR UPDATE`,
          [order.coupon_code]
        );
        const coupon = coupRes.rows[0];

        const resUpd = await client.query<{ id: string; prev_status: string }>(
          `UPDATE public.coupon_reservations
           SET status = 'consumed',
               consumed_at = COALESCE(consumed_at, NOW()),
               resolved_by_admin = $2,
               resolved_at = NOW(),
               resolution_note = $3,
               updated_at = NOW()
           WHERE order_id = $1 AND status IN ('conflict_captured', 'expired', 'reserved')
           RETURNING id, status AS prev_status`,
          [order.id, admin.id, cleanNote || 'Fulfillment approved by admin']
        );

        if (resUpd.rows.length > 0 && coupon) {
          overrideExceededCap =
            coupon.max_uses !== null && Number(coupon.usage_count) >= Number(coupon.max_uses);
          await client.query(
            `UPDATE public.coupons
             SET usage_count = usage_count + 1, updated_at = NOW()
             WHERE id = $1`,
            [coupon.id]
          );
          if (overrideExceededCap) {
            await client.query(
              `UPDATE public.coupon_reservations
               SET resolution_note = $2
               WHERE id = $1`,
              [
                resUpd.rows[0].id,
                `[ADMIN_OVERRIDE_EXCEEDED_CAP by=${admin.id}] ${cleanNote || 'Approved despite exhausted coupon cap'}`,
              ]
            );
          }
        }
      }

      // Fix 2: Multi-course fulfillment preserving existing progress
      let itemsToEnroll: Array<{ courseId: string; deliveryType: string }> = [];
      try {
        await client.query('SAVEPOINT sp_recon_oi');
        const oiRes = await client.query<{ course_id: string; delivery_type: string }>(
          `SELECT course_id, delivery_type FROM public.order_items WHERE order_id = $1`,
          [order.id]
        );
        itemsToEnroll = oiRes.rows.map((r) => ({
          courseId: r.course_id,
          deliveryType: r.delivery_type || order.delivery_type,
        }));
        await client.query('RELEASE SAVEPOINT sp_recon_oi');
      } catch (err: unknown) {
        await client.query('ROLLBACK TO SAVEPOINT sp_recon_oi');
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code?: unknown }).code)
            : '';
        if (code !== '42P01') throw err;
      }

      if (itemsToEnroll.length === 0) {
        itemsToEnroll = [{ courseId: order.course_id, deliveryType: order.delivery_type }];
      }

      for (const item of itemsToEnroll) {
        // ON CONFLICT preserves existing completion_percentage, last_accessed_at, enrolled_at
        await client.query(
          `INSERT INTO public.enrollments (id, student_id, course_id, delivery_type, source, status)
           VALUES ($1, $2, $3, $4::course_delivery_type, 'purchase', 'active')
           ON CONFLICT (student_id, course_id) DO UPDATE
             SET status = 'active'`,
          [`enr_${crypto.randomBytes(6).toString('hex')}`, order.user_id, item.courseId, item.deliveryType]
        );
      }

      await client.query(
        `UPDATE public.orders SET status = 'completed', updated_at = NOW() WHERE id = $1`,
        [order.id]
      );

      const finalNote = overrideExceededCap
        ? `[ADMIN_OVERRIDE_EXCEEDED_CAP] ${cleanNote || 'Fulfillment approved after captured payment verification.'}`
        : cleanNote || 'Fulfillment approved after captured payment verification.';

      await client.query(
        `UPDATE public.payment_reconciliation_exceptions
         SET status = 'fulfilled_by_admin',
             resolved_by_admin = $2,
             resolution_note = $3,
             resolved_at = NOW(),
             updated_at = NOW()
         WHERE id = $1`,
        [exc.id, admin.id, finalNote]
      );

      return {
        ok: true,
        msg: overrideExceededCap
          ? `Fulfillment approved (${itemsToEnroll.length} course(s)). Coupon capacity override recorded.`
          : `Fulfillment approved and ${itemsToEnroll.length} course enrollment(s) activated.`,
        overrideExceededCap,
      };
    });

    if (result.ok) {
      safeSecondaryAuditLog(admin.id, 'RECON_FULFILLMENT_APPROVED', 'PaymentReconciliation', cleanId, {
        note: cleanNote,
        overrideExceededCap: result.overrideExceededCap,
      });
      revalidatePath('/admin/payment-reconciliation');
      revalidatePath('/admin/orders');
    }
    return { success: result.ok, message: result.msg };
  } catch (err) {
    console.error('[RECON_APPROVE] Failed:', err instanceof Error ? err.message : 'Unknown error');
    return { success: false, message: 'Unable to approve fulfillment right now.' };
  }
}

/**
 * Admin-only: Approve refund for an open reconciliation exception using the existing
 * authoritative refundOrder() workflow (never trusts client-supplied amounts).
 * Fix 4: Idempotent reconciliation if previous refund already completed on the order.
 */
export async function initiateExceptionRefundAction(
  exceptionId: string,
  reason: string
): Promise<{ success: boolean; message: string }> {
  const admin = await requireRole(['admin']);
  const cleanId = exceptionId.trim();
  const cleanReason = reason.trim().slice(0, 500) || 'Reconciliation refund approved by admin';
  if (!cleanId) return { success: false, message: 'Invalid exception ID.' };

  const pool = getPool();
  if (!pool) return { success: false, message: 'Database unavailable.' };

  try {
    const check = await pool.query<{
      order_id: string;
      exc_status: string;
      order_status: string | null;
    }>(
      `SELECT e.order_id, e.status AS exc_status, o.status::text AS order_status
       FROM public.payment_reconciliation_exceptions e
       LEFT JOIN public.orders o ON o.id = e.order_id
       WHERE e.id = $1
       LIMIT 1`,
      [cleanId]
    );
    const row = check.rows[0];
    if (!row) return { success: false, message: 'Exception record not found.' };
    if (row.exc_status !== 'open') {
      return { success: true, message: `Exception already resolved (${row.exc_status}).` };
    }

    // Fix 4: If previous refund already succeeded before exception status update failed,
    // reconcile exception cleanly WITHOUT calling refundOrder() a second time!
    if (row.order_status !== 'refunded') {
      await refundOrder(row.order_id, admin.id, cleanReason);
    }

    await pool.query(
      `UPDATE public.payment_reconciliation_exceptions
       SET status = 'refund_approved',
           resolved_by_admin = $2,
           resolution_note = $3,
           resolved_at = NOW(),
           updated_at = NOW()
       WHERE id = $1 AND status = 'open'`,
      [
        cleanId,
        admin.id,
        row.order_status === 'refunded'
          ? `[RECONCILED_EXISTING_REFUND] ${cleanReason}`
          : cleanReason,
      ]
    );

    safeSecondaryAuditLog(admin.id, 'RECON_REFUND_APPROVED', 'PaymentReconciliation', cleanId, {
      orderId: row.order_id,
      reason: cleanReason,
      reconciledExistingRefund: row.order_status === 'refunded',
    });

    revalidatePath('/admin/payment-reconciliation');
    revalidatePath('/admin/orders');
    revalidatePath('/admin/refunds');
    return {
      success: true,
      message:
        row.order_status === 'refunded'
          ? 'Existing completed refund reconciled cleanly (no duplicate refund initiated).'
          : 'Refund processed via authoritative refund workflow.',
    };
  } catch (err) {
    console.error('[RECON_REFUND] Failed:', err instanceof Error ? err.message : 'Unknown error');
    return { success: false, message: 'Unable to initiate refund right now.' };
  }
}

/**
 * Admin-only: Update coupon reservation & refund restoration policy controls.
 * Validates all numeric bounds strictly server-side.
 */
export async function updateCouponPolicyAction(
  couponId: string,
  input: {
    maxUses: number | null;
    maxUsesPerUser: number | null;
    reservationTtlMinutes: number;
    restoreOnFullRefund: boolean;
    restoreOnPartialRefund: boolean;
  }
): Promise<{ success: boolean; message: string }> {
  const admin = await requireRole(['admin']);
  const cleanId = couponId.trim();
  if (!cleanId) return { success: false, message: 'Invalid coupon ID.' };

  if (input.maxUses !== null && (!Number.isInteger(input.maxUses) || input.maxUses < 1)) {
    return { success: false, message: 'Global usage limit must be a positive integer or unlimited.' };
  }
  if (
    input.maxUsesPerUser !== null &&
    (!Number.isInteger(input.maxUsesPerUser) || input.maxUsesPerUser < 1)
  ) {
    return {
      success: false,
      message: 'Per-student usage limit must be a positive integer or unlimited.',
    };
  }
  if (
    !Number.isInteger(input.reservationTtlMinutes) ||
    input.reservationTtlMinutes < 5 ||
    input.reservationTtlMinutes > 60
  ) {
    return {
      success: false,
      message: 'Reservation TTL must be an integer between 5 and 60 minutes.',
    };
  }

  const pool = getPool();
  if (!pool) return { success: false, message: 'Database unavailable.' };

  try {
    const res = await pool.query(
      `UPDATE public.coupons
       SET max_uses = $2,
           max_uses_per_user = $3,
           reservation_ttl_minutes = $4,
           restore_on_full_refund = $5,
           restore_on_partial_refund = $6,
           updated_at = NOW()
       WHERE id = $1
       RETURNING code`,
      [
        cleanId,
        input.maxUses,
        input.maxUsesPerUser,
        input.reservationTtlMinutes,
        Boolean(input.restoreOnFullRefund),
        Boolean(input.restoreOnPartialRefund),
      ]
    );
    if (res.rows.length === 0) {
      return { success: false, message: 'Coupon not found.' };
    }

    safeSecondaryAuditLog(admin.id, 'COUPON_POLICY_UPDATED', 'Coupon', cleanId, {
      maxUses: input.maxUses,
      maxUsesPerUser: input.maxUsesPerUser,
      reservationTtlMinutes: input.reservationTtlMinutes,
      restoreOnFullRefund: input.restoreOnFullRefund,
      restoreOnPartialRefund: input.restoreOnPartialRefund,
    });

    revalidatePath('/admin/coupons');
    return { success: true, message: `Policy updated for coupon ${res.rows[0].code}.` };
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    if (code === '42703') {
      return {
        success: false,
        message: 'Coupon reservation migration has not been applied to this database yet.',
      };
    }
    console.error('[COUPON_POLICY] Update failed:', err instanceof Error ? err.message : 'Unknown error');
    return { success: false, message: 'Unable to update coupon policy.' };
  }
}
