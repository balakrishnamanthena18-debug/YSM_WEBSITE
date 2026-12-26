'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { refundOrderAction } from '@/app/actions/admin';
import type { AdminRefundRow } from '@/lib/admin/admin-queries';

interface EligibleOrderOption {
  id: string;
  orderNumber: string;
  studentEmail: string;
  finalAmount: number;
}

interface PaginationSummary {
  page: number;
  totalPages: number;
  total: number;
}

interface AdminRefundsClientProps {
  refunds: AdminRefundRow[];
  refundsPagination?: PaginationSummary;
  eligibleOrders: EligibleOrderOption[];
  eligibleOrdersPagination?: PaginationSummary;
}

export function AdminRefundsClient({
  refunds,
  refundsPagination,
  eligibleOrders,
  eligibleOrdersPagination,
}: AdminRefundsClientProps) {
  const router = useRouter();
  const [selectedOrderId, setSelectedOrderId] = useState(eligibleOrders[0]?.id || '');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const handleRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrderId || submitting) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await refundOrderAction(
        selectedOrderId,
        reason.trim() || 'Admin processed refund'
      );
      if (res.success) {
        setFeedback({ type: 'ok', text: 'Refund processed and enrollment access revoked.' });
        setReason('');
        router.refresh();
      } else {
        setFeedback({ type: 'err', text: res.error || 'Refund could not be processed.' });
      }
    } catch {
      setFeedback({ type: 'err', text: 'Unexpected error processing refund.' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleRefund}
        className="rounded-2xl bg-white border border-[#E3ECEA] p-5 shadow-2xs space-y-4"
      >
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-[#111817]">Process Order Refund</h2>
          <span className="font-mono text-[11px] text-[#586765]">
            Eligible Completed Orders: {eligibleOrdersPagination?.total ?? eligibleOrders.length}
          </span>
        </div>
        {eligibleOrders.length === 0 ? (
          <p className="text-xs text-[#586765]">
            No completed orders are currently eligible for refund.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <select
              value={selectedOrderId}
              onChange={(e) => setSelectedOrderId(e.target.value)}
              className="h-10 px-3.5 rounded-lg border border-[#E3ECEA] text-sm text-[#111817] bg-white"
            >
              {eligibleOrders.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.orderNumber} — {o.studentEmail} (₹{o.finalAmount.toLocaleString('en-IN')})
                </option>
              ))}
            </select>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Refund reason (optional)"
              className="h-10 px-3.5 rounded-lg border border-[#E3ECEA] text-sm text-[#111817]"
            />
            <button
              type="submit"
              disabled={submitting}
              className="h-10 px-5 rounded-lg bg-[#176B68] hover:bg-[#104E4D] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
            >
              {submitting ? 'Processing...' : 'Issue Refund'}
            </button>
          </div>
        )}
        {eligibleOrdersPagination && eligibleOrdersPagination.totalPages > 1 && (
          <div className="flex items-center justify-between text-xs text-[#586765] pt-1">
            <span className="font-mono">
              Eligible orders page {eligibleOrdersPagination.page} of {eligibleOrdersPagination.totalPages}
            </span>
            <div className="flex items-center gap-2">
              {eligibleOrdersPagination.page > 1 && (
                <Link
                  href={`/admin/refunds?page=${refundsPagination?.page || 1}&ordersPage=${eligibleOrdersPagination.page - 1}`}
                  className="px-2.5 py-1 rounded-md border border-[#E3ECEA] bg-white hover:bg-[#F8FAFA] font-semibold text-[#111817]"
                >
                  &larr; Prev Orders
                </Link>
              )}
              {eligibleOrdersPagination.page < eligibleOrdersPagination.totalPages && (
                <Link
                  href={`/admin/refunds?page=${refundsPagination?.page || 1}&ordersPage=${eligibleOrdersPagination.page + 1}`}
                  className="px-2.5 py-1 rounded-md border border-[#E3ECEA] bg-white hover:bg-[#F8FAFA] font-semibold text-[#111817]"
                >
                  More Orders &rarr;
                </Link>
              )}
            </div>
          </div>
        )}
        {feedback && (
          <p
            className={`text-xs font-medium ${
              feedback.type === 'ok' ? 'text-emerald-700' : 'text-red-600'
            }`}
          >
            {feedback.text}
          </p>
        )}
      </form>

      <div className="rounded-2xl bg-white border border-[#E3ECEA] shadow-2xs overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[#E3ECEA] bg-[#F8FAFA] text-[11px] font-mono uppercase tracking-wider text-[#586765]">
              <th className="py-3 px-4">Order</th>
              <th className="py-3 px-4">Student</th>
              <th className="py-3 px-4">Amount</th>
              <th className="py-3 px-4">Reason</th>
              <th className="py-3 px-4">Date</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E3ECEA] text-sm">
            {refunds.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-10 text-center text-sm text-[#586765]">
                  No refunds have been recorded yet.
                </td>
              </tr>
            ) : (
              refunds.map((r) => (
                <tr key={r.id} className="hover:bg-[#F8FAFA]">
                  <td className="py-3 px-4 font-mono text-xs font-bold text-[#176B68]">
                    {r.orderNumber}
                  </td>
                  <td className="py-3 px-4">
                    <div className="font-semibold text-[#111817]">{r.studentName}</div>
                    <div className="text-xs text-[#586765]">{r.studentEmail}</div>
                  </td>
                  <td className="py-3 px-4 font-semibold text-[#111817]">
                    ₹{r.amount.toLocaleString('en-IN')}
                  </td>
                  <td className="py-3 px-4 text-xs text-[#586765]">{r.reason || '—'}</td>
                  <td className="py-3 px-4 text-xs text-[#586765]">
                    {new Date(r.createdAt).toLocaleDateString('en-IN')}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {refundsPagination && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#586765]">
          <span className="font-mono">
            Showing {refunds.length} of {refundsPagination.total} refunds • Page {refundsPagination.page} of {refundsPagination.totalPages}
          </span>
          {refundsPagination.totalPages > 1 && (
            <div className="flex items-center gap-2">
              {refundsPagination.page > 1 ? (
                <Link
                  href={`/admin/refunds?page=${refundsPagination.page - 1}&ordersPage=${eligibleOrdersPagination?.page || 1}`}
                  className="px-3 py-1.5 rounded-lg border border-[#E3ECEA] bg-white hover:bg-[#F8FAFA] font-semibold text-[#111817]"
                >
                  &larr; Previous
                </Link>
              ) : (
                <span className="px-3 py-1.5 rounded-lg border border-[#E3ECEA] bg-[#F8FAFA] text-[#9AA8A6]">
                  &larr; Previous
                </span>
              )}
              {refundsPagination.page < refundsPagination.totalPages ? (
                <Link
                  href={`/admin/refunds?page=${refundsPagination.page + 1}&ordersPage=${eligibleOrdersPagination?.page || 1}`}
                  className="px-3 py-1.5 rounded-lg border border-[#E3ECEA] bg-white hover:bg-[#F8FAFA] font-semibold text-[#111817]"
                >
                  Next &rarr;
                </Link>
              ) : (
                <span className="px-3 py-1.5 rounded-lg border border-[#E3ECEA] bg-[#F8FAFA] text-[#9AA8A6]">
                  Next &rarr;
                </span>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
