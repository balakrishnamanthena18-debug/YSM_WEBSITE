import React from 'react';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth/session';
import { getAllOrders, getAllUsers } from '@/lib/db';
import { getAdminRefundsList } from '@/lib/admin/admin-queries';
import { AdminPageShell } from '@/components/admin/AdminPageShell';
import { AdminRefundsClient } from '@/components/admin/AdminRefundsClient';

export const dynamic = 'force-dynamic';

export default async function AdminRefundsPage() {
  const session = await getSession();
  if (!session) redirect('/login');
  if (session.user.role === 'instructor') redirect('/admin/courses');
  if (session.user.role !== 'admin') redirect('/learning');

  const [refunds, orders, users] = await Promise.all([
    getAdminRefundsList(),
    getAllOrders(),
    getAllUsers(),
  ]);

  const userEmailMap = new Map(users.map((u) => [u.id, u.email]));
  const eligibleOrders = orders
    .filter((o) => o.status === 'completed')
    .map((o) => ({
      id: o.id,
      orderNumber: o.orderNumber,
      studentEmail: userEmailMap.get(o.studentId) || o.studentId,
      finalAmount: o.totalAmount,
    }));

  return (
    <AdminPageShell
      eyebrow="Commerce • Refunds"
      title="Refunds"
      description="Process order refunds and review historical refund records in PostgreSQL (refunds)."
    >
      <AdminRefundsClient refunds={refunds} eligibleOrders={eligibleOrders} />
    </AdminPageShell>
  );
}
