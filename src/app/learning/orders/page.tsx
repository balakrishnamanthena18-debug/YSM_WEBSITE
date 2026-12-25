import React from 'react';
import { requireAuth } from '@/lib/auth/session';
import { getPool } from '@/lib/db/postgres';
import { StudentOrdersClient } from '@/components/learning/StudentOrdersClient';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'My Orders & Payments | YSM Infotech LMS',
};

export default async function StudentOrdersPage() {
  const user = await requireAuth();
  const pool = getPool();
  if (!pool) {
    throw new Error('PostgreSQL connection pool is not configured.');
  }

  const [ordersRes, paymentsRes] = await Promise.all([
    pool.query<{
      id: string;
      order_number: string;
      course_title: string;
      base_amount: string;
      discount_amount: string;
      coupon_code: string | null;
      total_amount: string;
      currency: string;
      status: string;
      razorpay_order_id: string | null;
      created_at: Date;
    }>(
      `SELECT o.id, o.order_number, COALESCE(c.title, o.course_title) AS course_title, o.base_price AS base_amount, o.discount_amount,
              o.coupon_code, o.total_amount, o.currency, o.status::text AS status,
              o.razorpay_order_id, o.created_at
       FROM public.orders o
       JOIN public.courses c ON c.id = o.course_id
       WHERE o.user_id = $1
       ORDER BY o.created_at DESC`,
      [user.id]
    ),
    pool.query<{
      id: string;
      order_id: string;
      razorpay_payment_id: string | null;
      status: string;
      method: string | null;
      captured_at: Date;
    }>(
      `SELECT p.id, p.order_id, p.razorpay_payment_id, p.status::text AS status, p.method, p.captured_at
       FROM public.payments p
       JOIN public.orders o ON o.id = p.order_id
       WHERE o.user_id = $1`,
      [user.id]
    ),
  ]);

  let lifecycleMigrationPending = false;
  const attemptsByOrder = new Map<
    string,
    Array<{
      id: string;
      attemptNumber: number;
      status: string;
      razorpayOrderId: string | null;
      razorpayPaymentId: string | null;
      errorDescription: string | null;
      createdAt: string;
    }>
  >();

  try {
    const attRes = await pool.query<{
      id: string;
      order_id: string;
      attempt_number: number;
      status: string;
      razorpay_order_id: string | null;
      razorpay_payment_id: string | null;
      error_description: string | null;
      created_at: Date;
    }>(
      `SELECT id, order_id, attempt_number, status, razorpay_order_id, razorpay_payment_id, error_description, created_at
       FROM public.payment_attempts
       WHERE user_id = $1
       ORDER BY attempt_number DESC`,
      [user.id]
    );
    for (const a of attRes.rows) {
      const list = attemptsByOrder.get(a.order_id) || [];
      list.push({
        id: a.id,
        attemptNumber: a.attempt_number,
        status: a.status,
        razorpayOrderId: a.razorpay_order_id,
        razorpayPaymentId: a.razorpay_payment_id,
        errorDescription: a.error_description,
        createdAt: new Date(a.created_at).toISOString(),
      });
      attemptsByOrder.set(a.order_id, list);
    }
  } catch (err: unknown) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
    if (code === '42P01') lifecycleMigrationPending = true;
    else throw err;
  }

  let supportRequests: Array<{
    id: string;
    referenceCode: string;
    orderId: string;
    category: string;
    description: string;
    status: string;
    adminResolutionNote: string | null;
    createdAt: string;
  }> = [];
  try {
    const supRes = await pool.query<{
      id: string;
      reference_code: string;
      order_id: string;
      category: string;
      description: string;
      status: string;
      admin_resolution_note: string | null;
      created_at: Date;
    }>(
      `SELECT id, reference_code, order_id, category, description, status, admin_resolution_note, created_at
       FROM public.payment_support_requests
       WHERE user_id = $1
       ORDER BY created_at DESC`,
      [user.id]
    );
    supportRequests = supRes.rows.map((s) => ({
      id: s.id,
      referenceCode: s.reference_code,
      orderId: s.order_id,
      category: s.category,
      description: s.description,
      status: s.status,
      adminResolutionNote: s.admin_resolution_note,
      createdAt: new Date(s.created_at).toISOString(),
    }));
  } catch (err: unknown) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
    if (code === '42P01') lifecycleMigrationPending = true;
    else throw err;
  }

  const paymentByOrder = new Map(paymentsRes.rows.map((p) => [p.order_id, p]));

  const orders = ordersRes.rows.map((o) => {
    const pay = paymentByOrder.get(o.id);
    return {
      id: o.id,
      orderNumber: o.order_number,
      courseTitle: o.course_title,
      baseAmount: Number(o.base_amount),
      discountAmount: Number(o.discount_amount),
      couponCode: o.coupon_code,
      totalAmount: Number(o.total_amount),
      currency: o.currency,
      status: o.status,
      razorpayOrderId: o.razorpay_order_id,
      razorpayPaymentId: pay?.razorpay_payment_id || null,
      paymentStatus: pay?.status || o.status,
      createdAt: new Date(o.created_at).toISOString(),
      attempts: attemptsByOrder.get(o.id) || [],
    };
  });

  return (
    <StudentOrdersClient
      studentName={user.name}
      studentEmail={user.email}
      orders={orders}
      supportRequests={supportRequests}
      lifecycleMigrationPending={lifecycleMigrationPending}
    />
  );
}
