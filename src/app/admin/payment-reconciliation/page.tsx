import React from 'react';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth/session';
import {
  getReconciliationExceptionsPage,
  getReconciliationSummary,
  type ReconciliationFilters,
} from '@/lib/admin/payment-reconciliation';
import { PaymentReconciliationClient } from '@/components/admin/PaymentReconciliationClient';

export const metadata = {
  title: 'Payment Reconciliation | YSM Admin LMS',
  description: 'Review and resolve captured-payment exceptions and coupon capacity conflicts.',
};

export const dynamic = 'force-dynamic';

export default async function AdminPaymentReconciliationPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | undefined>>;
}) {
  const session = await getSession();
  if (!session || session.user.role !== 'admin') {
    redirect('/admin/courses');
  }

  const sp = searchParams ? await searchParams : {};
  const filters: ReconciliationFilters = {
    search: sp.search || undefined,
    status: sp.status || undefined,
    exceptionType: sp.exceptionType || undefined,
    dateFrom: sp.dateFrom || undefined,
    dateTo: sp.dateTo || undefined,
    page: Math.max(1, Number.parseInt(sp.page || '1', 10) || 1),
    pageSize: 25,
  };

  const [summary, pageData] = await Promise.all([
    getReconciliationSummary(),
    getReconciliationExceptionsPage(filters),
  ]);

  return (
    <PaymentReconciliationClient
      summary={summary}
      pageData={pageData}
      initialFilters={filters}
    />
  );
}
