import React from 'react';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth/session';
import { getAdminPaymentsList } from '@/lib/admin/admin-queries';
import { getPool } from '@/lib/db/postgres';
import { AdminPageShell } from '@/components/admin/AdminPageShell';
import { AdminPaymentsClient } from '@/components/admin/AdminPaymentsClient';

export const dynamic = 'force-dynamic';

export default async function AdminPaymentsPage() {
  const session = await getSession();
  if (!session) redirect('/login');
  if (session.user.role === 'instructor') redirect('/admin/courses');
  if (session.user.role !== 'admin') redirect('/learning');

  const payments = await getAdminPaymentsList();
  const capturedTotal = payments
    .filter((p) => p.status === 'captured')
    .reduce((sum, p) => sum + p.amount, 0);

  const capturedCountByOrder = new Map<string, number>();
  for (const p of payments) {
    if (p.status === 'captured') {
      capturedCountByOrder.set(p.orderNumber, (capturedCountByOrder.get(p.orderNumber) || 0) + 1);
    }
  }
  const duplicateOrderNumbers = Array.from(capturedCountByOrder.entries())
    .filter(([, count]) => count > 1)
    .map(([ordNum]) => ordNum);

  const pool = getPool();
  let lifecycleMigrationPending = false;
  let attempts: Array<{
    id: string;
    orderNumber: string;
    studentEmail: string;
    attemptNumber: number;
    status: string;
    razorpayOrderId: string | null;
    razorpayPaymentId: string | null;
    errorDescription: string | null;
    createdAt: string;
  }> = [];
  let supportRequests: Array<{
    id: string;
    referenceCode: string;
    orderNumber: string;
    studentEmail: string;
    category: string;
    description: string;
    transactionRef: string | null;
    status: string;
    adminResolutionNote: string | null;
    createdAt: string;
  }> = [];
  let auditEvents: Array<{
    id: string;
    action: string;
    entityId: string;
    timestamp: string;
  }> = [];

  if (pool) {
    try {
      const attRes = await pool.query<{
        id: string;
        order_number: string;
        student_email: string;
        attempt_number: number;
        status: string;
        razorpay_order_id: string | null;
        razorpay_payment_id: string | null;
        error_description: string | null;
        created_at: Date;
      }>(`
        SELECT pa.id, o.order_number, u.email AS student_email, pa.attempt_number, pa.status,
               pa.razorpay_order_id, pa.razorpay_payment_id, pa.error_description, pa.created_at
        FROM public.payment_attempts pa
        JOIN public.orders o ON o.id = pa.order_id
        JOIN public.users u ON u.id = pa.user_id
        ORDER BY pa.created_at DESC
        LIMIT 100
      `);
      attempts = attRes.rows.map((a) => ({
        id: a.id,
        orderNumber: a.order_number,
        studentEmail: a.student_email,
        attemptNumber: a.attempt_number,
        status: a.status,
        razorpayOrderId: a.razorpay_order_id,
        razorpayPaymentId: a.razorpay_payment_id,
        errorDescription: a.error_description,
        createdAt: new Date(a.created_at).toISOString(),
      }));
    } catch (err: unknown) {
      const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
      if (code === '42P01') lifecycleMigrationPending = true;
      else throw err;
    }

    try {
      const supRes = await pool.query<{
        id: string;
        reference_code: string;
        order_number: string;
        student_email: string;
        category: string;
        description: string;
        transaction_ref: string | null;
        status: string;
        admin_resolution_note: string | null;
        created_at: Date;
      }>(`
        SELECT sr.id, sr.reference_code, o.order_number, u.email AS student_email, sr.category,
               sr.description, sr.transaction_ref, sr.status, sr.admin_resolution_note, sr.created_at
        FROM public.payment_support_requests sr
        JOIN public.orders o ON o.id = sr.order_id
        JOIN public.users u ON u.id = sr.user_id
        ORDER BY sr.created_at DESC
        LIMIT 100
      `);
      supportRequests = supRes.rows.map((s) => ({
        id: s.id,
        referenceCode: s.reference_code,
        orderNumber: s.order_number,
        studentEmail: s.student_email,
        category: s.category,
        description: s.description,
        transactionRef: s.transaction_ref,
        status: s.status,
        adminResolutionNote: s.admin_resolution_note,
        createdAt: new Date(s.created_at).toISOString(),
      }));
    } catch (err: unknown) {
      const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
      if (code === '42P01') lifecycleMigrationPending = true;
      else throw err;
    }

    const audRes = await pool.query<{
      id: string;
      action: string;
      entity_id: string;
      timestamp: Date;
    }>(`
      SELECT id, action, entity_id, timestamp
      FROM public.audit_logs
      WHERE action IN (
        'ORDER_CREATED', 'PAYMENT_RETRY_INITIATED', 'PAYMENT_SUPPORT_SUBMITTED',
        'PAYMENT_SUPPORT_UPDATED', 'ORDER_REFUNDED'
      )
      ORDER BY timestamp DESC
      LIMIT 50
    `);
    auditEvents = audRes.rows.map((e) => ({
      id: e.id,
      action: e.action,
      entityId: e.entity_id,
      timestamp: new Date(e.timestamp).toISOString(),
    }));
  }

  return (
    <AdminPageShell
      eyebrow="Commerce • Razorpay Ledger"
      title="Payments & Transactions"
      description="Verified payment transactions, multi-attempt logs, duplicate capture alerts, and support requests."
      actions={
        <div className="px-3.5 py-2 rounded-xl bg-white border border-[#E3ECEA] text-xs font-semibold text-[#111817]">
          Captured Total:{' '}
          <span className="text-[#176B68] font-bold">
            ₹{capturedTotal.toLocaleString('en-IN')}
          </span>
        </div>
      }
    >
      <AdminPaymentsClient
        payments={payments.map((p) => ({
          id: p.id,
          orderId: p.orderId,
          orderNumber: p.orderNumber,
          studentName: p.studentName,
          studentEmail: p.studentEmail,
          razorpayPaymentId: p.razorpayPaymentId,
          razorpayOrderId: p.razorpayOrderId,
          method: p.method,
          amount: p.amount,
          status: p.status,
          capturedAt: p.capturedAt || '',
        }))}
        attempts={attempts}
        supportRequests={supportRequests}
        duplicateOrderNumbers={duplicateOrderNumbers}
        auditEvents={auditEvents}
        lifecycleMigrationPending={lifecycleMigrationPending}
      />
    </AdminPageShell>
  );
}
