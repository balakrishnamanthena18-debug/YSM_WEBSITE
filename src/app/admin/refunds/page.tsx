import React from 'react';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth/session';
import { getEligibleOrdersForRefundPage } from '@/lib/db';
import { getAdminRefundsPage } from '@/lib/admin/admin-queries';
import { AdminPageShell } from '@/components/admin/AdminPageShell';
import { AdminRefundsClient } from '@/components/admin/AdminRefundsClient';

export const dynamic = 'force-dynamic';

export default async function AdminRefundsPage({
  searchParams,
}: {
  searchParams?: Promise<{ page?: string; ordersPage?: string }>;
}) {
  const session = await getSession();
  if (!session) redirect('/login');
  if (session.user.role === 'instructor') redirect('/admin/courses');
  if (session.user.role !== 'admin') redirect('/learning');

  const resolvedParams = searchParams ? await searchParams : {};
  const refundsPageNum = Math.max(1, Number.parseInt(resolvedParams.page || '1', 10) || 1);
  const ordersPageNum = Math.max(1, Number.parseInt(resolvedParams.ordersPage || '1', 10) || 1);

  const [refundsPage, eligibleOrdersPage] = await Promise.all([
    getAdminRefundsPage({ page: refundsPageNum, pageSize: 25 }),
    getEligibleOrdersForRefundPage({ page: ordersPageNum, pageSize: 50 }),
  ]);

  return (
    <AdminPageShell
      eyebrow="Commerce • Refunds"
      title="Refunds"
      description="Process order refunds and review historical refund records in PostgreSQL (refunds)."
    >
      <AdminRefundsClient
        refunds={refundsPage.items}
        refundsPagination={{
          page: refundsPage.page,
          totalPages: refundsPage.totalPages,
          total: refundsPage.total,
        }}
        eligibleOrders={eligibleOrdersPage.items}
        eligibleOrdersPagination={{
          page: eligibleOrdersPage.page,
          totalPages: eligibleOrdersPage.totalPages,
          total: eligibleOrdersPage.total,
        }}
      />
    </AdminPageShell>
  );
}
