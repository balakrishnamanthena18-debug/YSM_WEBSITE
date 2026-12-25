'use server';

import crypto from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { getSession } from '@/lib/auth/session';
import { getPool } from '@/lib/db/postgres';
import { logAuditAction } from '@/lib/db';
import { sendAdminLifecycleAlertEmail, sendSupportRequestReceivedEmail } from '@/lib/email/mailer';
import { recordAdminNotification } from '@/lib/notifications/admin-notifications';
import type { SupportCategory } from '@/lib/payments/lifecycle';

const VALID_CATEGORIES: Record<SupportCategory, string> = {
  amount_deducted_not_confirmed: 'Amount deducted but order not confirmed',
  payment_failed: 'Payment failed',
  duplicate_payment: 'Duplicate payment',
  receipt_missing: 'Receipt missing',
  refund_not_received: 'Refund not received',
  other: 'Other payment issue',
};

const SENSITIVE_CARD_PATTERN = /\b(?:\d[ -]*?){13,19}\b|\bcvv\b|\botp\b/i;

export async function submitPaymentSupportRequestAction(params: {
  orderId: string;
  paymentAttemptId?: string;
  category: SupportCategory;
  description: string;
  transactionRef?: string;
}) {
  const session = await getSession();
  if (!session) {
    return { success: false, error: 'Authentication required.' };
  }

  const pool = getPool();
  if (!pool) return { success: false, error: 'Database pool is not configured.' };

  if (!VALID_CATEGORIES[params.category]) {
    return { success: false, error: 'Invalid issue category.' };
  }

  const desc = (params.description || '').trim();
  if (desc.length < 10 || desc.length > 2000) {
    return { success: false, error: 'Description must be between 10 and 2,000 characters.' };
  }
  if (SENSITIVE_CARD_PATTERN.test(desc)) {
    return {
      success: false,
      error: 'Never include card numbers, CVV, passwords, or OTPs in support requests.',
    };
  }

  const ordRes = await pool.query<{ id: string; order_number: string; user_id: string }>(
    `SELECT id, order_number, user_id FROM public.orders WHERE id = $1 AND user_id = $2 LIMIT 1`,
    [params.orderId, session.user.id]
  );
  const order = ordRes.rows[0];
  if (!order) {
    return { success: false, error: 'Order not found or unauthorized.' };
  }

  const id = `sup_${crypto.randomBytes(8).toString('hex')}`;
  const referenceCode = `YSM-SUP-${new Date().getFullYear()}-${crypto.randomInt(100000, 999999)}`;

  try {
    await pool.query(
      `INSERT INTO public.payment_support_requests
         (id, reference_code, user_id, order_id, payment_attempt_id, category, description, transaction_ref, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'submitted')`,
      [
        id,
        referenceCode,
        session.user.id,
        order.id,
        params.paymentAttemptId || null,
        params.category,
        desc,
        params.transactionRef?.trim() || null,
      ]
    );
  } catch (err: unknown) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
    if (code === '42P01') {
      return {
        success: false,
        error:
          'Pending migration: apply 20261224000003_checkout_payment_lifecycle.sql after owner approval.',
      };
    }
    throw err;
  }

  logAuditAction(session.user.id, 'PAYMENT_SUPPORT_SUBMITTED', 'Order', order.id, {
    referenceCode,
    category: params.category,
  });

  sendSupportRequestReceivedEmail({
    toEmail: session.user.email,
    recipientName: session.user.name,
    referenceCode,
    orderNumber: order.order_number,
    categoryLabel: VALID_CATEGORIES[params.category],
  }).catch(() => {});

  recordAdminNotification({
    dedupeKey: `sup_${id}`,
    eventType: 'PAYMENT_SUPPORT_REQUEST',
    title: `Payment support request ${referenceCode}`,
    message: `${session.user.name} • ${order.order_number} • ${VALID_CATEGORIES[params.category]}`,
    studentId: session.user.id,
    orderId: order.id,
    paymentAttemptId: params.paymentAttemptId || null,
    linkUrl: '/admin/payments',
  }).then((n) => {
    if (n.inserted) {
      sendAdminLifecycleAlertEmail({
        title: `New Payment Support Request: ${referenceCode}`,
        summary: 'A student submitted a payment support request.',
        details: [
          `Student: ${session.user.name} (${session.user.email})`,
          `Order: ${order.order_number}`,
          `Category: ${VALID_CATEGORIES[params.category]}`,
        ],
        actionLabel: 'Resolve Support Request',
        actionPath: '/admin/payments',
      }).catch(() => {});
    }
  }).catch(() => {});

  revalidatePath('/learning/orders');
  revalidatePath('/admin/payments');
  return { success: true, referenceCode };
}

export async function resolvePaymentSupportRequestAction(params: {
  requestId: string;
  status: 'under_review' | 'resolved' | 'rejected';
  resolutionNote?: string;
}) {
  const session = await getSession();
  if (!session || session.user.role !== 'admin') {
    throw new Error('FORBIDDEN: Administrator access required.');
  }

  const pool = getPool();
  if (!pool) return { success: false, error: 'Database pool is not configured.' };

  if (!['under_review', 'resolved', 'rejected'].includes(params.status)) {
    return { success: false, error: 'Invalid status.' };
  }

  try {
    const res = await pool.query(
      `UPDATE public.payment_support_requests
       SET status = $2,
           admin_resolution_note = COALESCE($3, admin_resolution_note),
           resolved_by = CASE WHEN $2 IN ('resolved', 'rejected') THEN $4 ELSE resolved_by END,
           resolved_at = CASE WHEN $2 IN ('resolved', 'rejected') THEN NOW() ELSE resolved_at END,
           updated_at = NOW()
       WHERE id = $1`,
      [params.requestId, params.status, params.resolutionNote?.trim() || null, session.user.id]
    );
    if ((res.rowCount ?? 0) === 0) {
      return { success: false, error: 'Support request not found.' };
    }
  } catch (err: unknown) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
    if (code === '42P01') {
      return { success: false, error: 'Pending migration: payment_support_requests not applied.' };
    }
    throw err;
  }

  logAuditAction(session.user.id, 'PAYMENT_SUPPORT_UPDATED', 'PaymentSupportRequest', params.requestId, {
    status: params.status,
  });

  revalidatePath('/admin/payments');
  revalidatePath('/learning/orders');
  return { success: true };
}
