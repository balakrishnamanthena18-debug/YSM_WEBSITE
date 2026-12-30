import React from 'react';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth/session';
import {
  getAdminOrdersAuditPage,
  getAdminOrdersAuditSummary,
  getAdminOrdersFilterOptions,
  type AdminOrdersAuditFilters,
} from '@/lib/admin/orders-audit';
import { AdminOrdersAuditClient } from '@/components/admin/AdminOrdersAuditClient';

export const metadata = {
  title: 'Orders & Financial Audit | YSM Admin LMS',
  description:
    'Enterprise financial transaction audit centre for course orders, historical pricing snapshots, Razorpay payments, refunds, and receipts.',
};

export const dynamic = 'force-dynamic';

export default async function AdminOrdersPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | undefined>>;
}) {
  const session = await getSession();
  if (!session || session.user.role !== 'admin') {
    redirect('/admin/courses');
  }

  const sp = searchParams ? await searchParams : {};
  const filters: AdminOrdersAuditFilters = {
    search: sp.search || undefined,
    status: sp.status || undefined,
    dateFrom: sp.dateFrom || undefined,
    dateTo: sp.dateTo || undefined,
    paymentMethod: sp.paymentMethod || undefined,
    courseId: sp.courseId || undefined,
    deliveryType: sp.deliveryType || undefined,
    page: Math.max(1, Number.parseInt(sp.page || '1', 10) || 1),
    pageSize: Number.parseInt(sp.pageSize || '25', 10) || 25,
  };

  const [summary, pageData, filterOptions] = await Promise.all([
    getAdminOrdersAuditSummary(),
    getAdminOrdersAuditPage(filters),
    getAdminOrdersFilterOptions(),
  ]);

  return (
    <AdminOrdersAuditClient
      summary={summary}
      pageData={pageData}
      filterOptions={filterOptions}
      initialFilters={filters}
    />
  );
}
