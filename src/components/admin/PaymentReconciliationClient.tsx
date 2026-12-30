'use client';

import React, { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type {
  ReconciliationExceptionRow,
  ReconciliationFilters,
  ReconciliationSummary,
} from '@/lib/admin/payment-reconciliation';
import {
  approveExceptionFulfillmentAction,
  initiateExceptionRefundAction,
} from '@/app/actions/payment-reconciliation';
import { formatIstDateTime, formatIstParts, NOT_RECORDED_LABEL } from '@/lib/payments/format-ist';

interface PaymentReconciliationClientProps {
  summary: ReconciliationSummary;
  pageData: {
    migrationApplied: boolean;
    items: ReconciliationExceptionRow[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  };
  initialFilters: ReconciliationFilters;
}

function money(val: number, currency = 'INR'): string {
  const prefix = currency.toUpperCase() === 'INR' ? '₹' : `${currency.toUpperCase()} `;
  return `${prefix}${Number(val || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function badgeClass(status: string): string {
  switch (status) {
    case 'open':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'fulfilled_by_admin':
      return 'bg-[#E6F4F8] text-[#094860] border-[#0EA5B7]/40';
    case 'refund_approved':
      return 'bg-slate-100 text-slate-700 border-slate-300';
    default:
      return 'bg-slate-50 text-slate-600 border-slate-200';
  }
}

export function PaymentReconciliationClient({
  summary,
  pageData,
  initialFilters,
}: PaymentReconciliationClientProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [search, setSearch] = useState(initialFilters.search || '');
  const [status, setStatus] = useState(initialFilters.status || '');
  const [exceptionType, setExceptionType] = useState(initialFilters.exceptionType || '');
  const [dateFrom, setDateFrom] = useState(initialFilters.dateFrom || '');
  const [dateTo, setDateTo] = useState(initialFilters.dateTo || '');

  const [selected, setSelected] = useState<ReconciliationExceptionRow | null>(null);
  const [note, setNote] = useState('');
  const [confirmMode, setConfirmMode] = useState<'fulfill' | 'refund' | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setConfirmMode(null);
        setSelected(null);
      }
    };
    if (selected) {
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
    }
  }, [selected]);

  const applyFilters = (e?: React.FormEvent, overrides?: Record<string, string | number>) => {
    if (e) e.preventDefault();
    const params = new URLSearchParams();
    const merged: Record<string, string | number> = {
      search: search.trim(),
      status,
      exceptionType,
      dateFrom,
      dateTo,
      page: 1,
      ...overrides,
    };
    for (const [k, v] of Object.entries(merged)) {
      if (String(v).trim()) params.set(k, String(v).trim());
    }
    const qs = params.toString();
    router.push(qs ? `/admin/payment-reconciliation?${qs}` : '/admin/payment-reconciliation');
  };

  const clearFilters = () => {
    setSearch('');
    setStatus('');
    setExceptionType('');
    setDateFrom('');
    setDateTo('');
    router.push('/admin/payment-reconciliation');
  };

  const runAction = () => {
    if (!selected || !confirmMode) return;
    setFeedback(null);
    startTransition(async () => {
      const res =
        confirmMode === 'fulfill'
          ? await approveExceptionFulfillmentAction(selected.id, note)
          : await initiateExceptionRefundAction(selected.id, note);
      setFeedback({ type: res.success ? 'ok' : 'err', text: res.message });
      if (res.success) {
        setConfirmMode(null);
        setSelected(null);
        setNote('');
        router.refresh();
      }
    });
  };

  const cards = [
    { label: 'Total Exceptions', value: summary.totalExceptions.toLocaleString('en-IN') },
    { label: 'Open Review', value: summary.openExceptions.toLocaleString('en-IN') },
    { label: 'Fulfilled by Admin', value: summary.fulfilledExceptions.toLocaleString('en-IN') },
    { label: 'Refund Approved', value: summary.refundApprovedExceptions.toLocaleString('en-IN') },
    { label: 'Amount Requiring Review', value: money(summary.totalCapturedAtRisk) },
  ];

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6">
      <div className="pb-5 border-b border-[#D7E7ED]">
        <div className="flex items-center gap-2 mb-1">
          <span className="w-2 h-2 rounded-full bg-[#0EA5B7]" />
          <span className="font-mono text-[11px] font-bold text-[#094860] uppercase tracking-wider">
            Payment Integrity &amp; Recovery
          </span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-[#082F3A] tracking-tight">
          Payment Reconciliation Centre
        </h1>
        <p className="text-xs sm:text-[13px] text-[#4C6670] mt-1">
          Review captured-payment exceptions caused by late webhooks, expired coupon holds, or capacity exhaustion. Automatic refunds are disabled.
        </p>
      </div>

      {!summary.migrationApplied && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <strong>Migration Pending:</strong>{' '}
          <code className="font-mono">20261230000000_coupon_reservations.sql</code> has not been applied to this database yet. Once applied, captured-payment reconciliation exceptions will populate here automatically.
        </div>
      )}

      {feedback && (
        <div
          role="status"
          className={`rounded-xl px-4 py-3 text-xs font-medium border ${
            feedback.type === 'ok'
              ? 'bg-[#E6F4F8] border-[#0EA5B7]/35 text-[#094860]'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {cards.map((c) => (
          <div key={c.label} className="bg-white rounded-xl border border-[#D7E7ED] p-4 shadow-2xs">
            <span className="text-[10px] font-mono uppercase tracking-wide text-[#556D76] block">
              {c.label}
            </span>
            <span className="text-lg sm:text-xl font-extrabold text-[#082F3A] tabular-nums mt-1 block">
              {c.value}
            </span>
          </div>
        ))}
      </div>

      {/* Filters */}
      <form
        onSubmit={(e) => applyFilters(e)}
        className="bg-white rounded-2xl border border-[#D7E7ED] p-4 grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-3"
      >
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Order ID, name, email, payment ID..."
          className="h-9 px-3 rounded-lg border border-[#D7E7ED] text-xs lg:col-span-2"
        />
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="h-9 px-2.5 rounded-lg border border-[#D7E7ED] text-xs bg-white"
        >
          <option value="">All Statuses</option>
          <option value="open">Open</option>
          <option value="fulfilled_by_admin">Fulfilled by Admin</option>
          <option value="refund_approved">Refund Approved</option>
          <option value="dismissed">Dismissed</option>
        </select>
        <select
          value={exceptionType}
          onChange={(e) => setExceptionType(e.target.value)}
          className="h-9 px-2.5 rounded-lg border border-[#D7E7ED] text-xs bg-white"
        >
          <option value="">All Reasons</option>
          <option value="coupon_capacity_exhausted">Coupon Capacity Exhausted</option>
          <option value="reservation_expired_conflict">Reservation Expired</option>
          <option value="enrollment_activation_failed">Enrollment Failed</option>
        </select>
        <input
          type="date"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
          aria-label="From date"
          className="h-9 px-2.5 rounded-lg border border-[#D7E7ED] text-xs"
        />
        <div className="flex gap-2">
          <button
            type="submit"
            className="flex-1 h-9 rounded-lg bg-[#094860] hover:bg-[#073649] text-white text-xs font-semibold cursor-pointer"
          >
            Apply
          </button>
          <button
            type="button"
            onClick={clearFilters}
            className="h-9 px-3 rounded-lg border border-[#D7E7ED] text-xs font-semibold text-[#4C6670] cursor-pointer"
          >
            Clear
          </button>
        </div>
      </form>

      {/* Exceptions Table */}
      <div className="overflow-x-auto bg-white rounded-2xl border border-[#D7E7ED] shadow-2xs">
        <table className="w-full text-xs text-left min-w-[920px]">
          <thead className="bg-[#F2F8FA] text-[#4C6670] font-mono uppercase text-[10px] border-b border-[#D7E7ED]">
            <tr>
              <th className="py-3 px-4">Order &amp; Date (IST)</th>
              <th className="py-3 px-4">Student</th>
              <th className="py-3 px-4">Course &amp; Coupon</th>
              <th className="py-3 px-4">Captured</th>
              <th className="py-3 px-4">Reason</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E3EEF2]">
            {pageData.items.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-[#4C6670]">
                  No captured-payment reconciliation exceptions recorded.
                </td>
              </tr>
            ) : (
              pageData.items.map((row) => {
                const dt = formatIstParts(row.createdAt);
                return (
                  <tr key={row.id} className="hover:bg-[#F8FCFD] align-top">
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div className="font-mono font-bold text-[#082F3A]">{row.orderNumber}</div>
                      <div className="text-[11px] font-mono text-[#556D76]">
                        {dt.date} {dt.time}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-[#082F3A]">{row.studentName}</div>
                      <div className="font-mono text-[11px] text-[#4C6670]">{row.studentEmail || NOT_RECORDED_LABEL}</div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-medium text-[#082F3A]">{row.courseTitle}</div>
                      <div className="font-mono text-[10.5px] text-[#094860]">{row.couponCode || 'No coupon'}</div>
                    </td>
                    <td className="py-3.5 px-4 font-mono font-bold text-[#082F3A] tabular-nums whitespace-nowrap">
                      {money(row.capturedAmount, row.currency)}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-[11px] text-[#4C6670]">
                      {row.exceptionType.replace(/_/g, ' ')}
                    </td>
                    <td className="py-3.5 px-4">
                      <span className={`inline-flex px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase border ${badgeClass(row.status)}`}>
                        {row.status.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => {
                          setSelected(row);
                          setNote(row.resolutionNote || '');
                          setConfirmMode(null);
                        }}
                        className="px-3 py-1.5 rounded-lg border border-[#D7E7ED] bg-white hover:border-[#094860] text-[#094860] font-semibold text-[11px] cursor-pointer"
                      >
                        Review
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div className="flex items-center justify-between text-xs text-[#4C6670] font-mono">
        <span>
          Showing {pageData.items.length} of {pageData.total} exception(s) &bull; Page {pageData.page} of {pageData.totalPages}
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={pageData.page <= 1}
            onClick={() => applyFilters(undefined, { page: pageData.page - 1 })}
            className="px-3 py-1.5 rounded-lg border border-[#D7E7ED] bg-white disabled:opacity-40 cursor-pointer"
          >
            &larr; Prev
          </button>
          <button
            type="button"
            disabled={pageData.page >= pageData.totalPages}
            onClick={() => applyFilters(undefined, { page: pageData.page + 1 })}
            className="px-3 py-1.5 rounded-lg border border-[#D7E7ED] bg-white disabled:opacity-40 cursor-pointer"
          >
            Next &rarr;
          </button>
        </div>
      </div>

      {/* Detail Drawer */}
      {selected && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#082F3A]/45"
          onClick={() => {
            setConfirmMode(null);
            setSelected(null);
          }}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="w-full max-w-xl bg-white h-full overflow-y-auto shadow-2xl border-l border-[#D7E7ED]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sticky top-0 bg-[#082F3A] text-white px-6 py-4 flex items-start justify-between border-b-2 border-[#0EA5B7]">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-wider text-[#22D3EE]">
                  Reconciliation Exception
                </p>
                <h2 className="font-mono font-bold text-base mt-0.5">{selected.orderNumber}</h2>
                <p className="text-[11px] text-sky-100">{formatIstDateTime(selected.createdAt)}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setConfirmMode(null);
                  setSelected(null);
                }}
                aria-label="Close drawer"
                className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white text-lg cursor-pointer"
              >
                &times;
              </button>
            </div>

            <div className="p-6 space-y-5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-xl bg-[#F2F8FA] border border-[#D7E7ED]">
                <div><span className="text-[#556D76] block">Student</span><strong>{selected.studentName}</strong></div>
                <div><span className="text-[#556D76] block">Email</span><strong className="font-mono break-all">{selected.studentEmail || NOT_RECORDED_LABEL}</strong></div>
                <div><span className="text-[#556D76] block">Course</span><strong>{selected.courseTitle}</strong></div>
                <div><span className="text-[#556D76] block">Coupon</span><strong className="font-mono">{selected.couponCode || 'None'}</strong></div>
                <div><span className="text-[#556D76] block">Captured Amount</span><strong className="font-mono text-[#094860]">{money(selected.capturedAmount, selected.currency)}</strong></div>
                <div><span className="text-[#556D76] block">Payment Status</span><strong className="uppercase">{selected.paymentStatus || NOT_RECORDED_LABEL}</strong></div>
                <div><span className="text-[#556D76] block">Razorpay Order ID</span><strong className="font-mono break-all">{selected.razorpayOrderId || NOT_RECORDED_LABEL}</strong></div>
                <div><span className="text-[#556D76] block">Razorpay Payment ID</span><strong className="font-mono break-all">{selected.razorpayPaymentId || NOT_RECORDED_LABEL}</strong></div>
                <div><span className="text-[#556D76] block">Reservation Status</span><strong className="uppercase">{selected.reservationStatus || NOT_RECORDED_LABEL}</strong></div>
                <div><span className="text-[#556D76] block">Enrollment Status</span><strong className="uppercase">{selected.enrollmentStatus}</strong></div>
              </div>

              <div className="p-4 rounded-xl border border-amber-200 bg-amber-50 text-amber-900">
                <strong className="block mb-1 font-mono text-[10.5px] uppercase">Exception Details</strong>
                {selected.details}
              </div>

              {selected.status === 'open' ? (
                <div className="space-y-3 pt-2 border-t border-[#D7E7ED]">
                  <label className="block font-semibold text-[#082F3A]">
                    Administrator Resolution Note
                    <textarea
                      rows={3}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="Document reason for fulfillment approval or refund..."
                      className="mt-1 w-full p-3 rounded-lg border border-[#D7E7ED] font-normal"
                    />
                  </label>

                  {!confirmMode ? (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => setConfirmMode('fulfill')}
                        className="px-4 py-2 rounded-lg bg-[#094860] hover:bg-[#073649] text-white font-semibold cursor-pointer"
                      >
                        Approve Fulfillment
                      </button>
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => setConfirmMode('refund')}
                        className="px-4 py-2 rounded-lg border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-800 font-semibold cursor-pointer"
                      >
                        Initiate Authorized Refund
                      </button>
                    </div>
                  ) : (
                    <div className="p-4 rounded-xl border border-[#094860]/30 bg-[#E6F4F8] space-y-2.5">
                      <p className="font-semibold text-[#082F3A]">
                        {confirmMode === 'fulfill'
                          ? 'Confirm: Activate enrollment and mark order completed?'
                          : 'Confirm: Execute authorized refund workflow for this captured payment?'}
                      </p>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={isPending}
                          onClick={runAction}
                          className="px-4 py-2 rounded-lg bg-[#094860] text-white font-semibold cursor-pointer disabled:opacity-60"
                        >
                          {isPending ? 'Processing...' : 'Confirm Action'}
                        </button>
                        <button
                          type="button"
                          disabled={isPending}
                          onClick={() => setConfirmMode(null)}
                          className="px-4 py-2 rounded-lg border border-[#D7E7ED] bg-white font-semibold cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-[#F2F8FA] border border-[#D7E7ED] space-y-1">
                  <div className="font-mono text-[10.5px] font-bold uppercase text-[#094860]">
                    Resolved: {selected.status.replace(/_/g, ' ')}
                  </div>
                  <div className="text-[#4C6670]">{selected.resolutionNote || NOT_RECORDED_LABEL}</div>
                  <div className="font-mono text-[11px] text-[#556D76]">
                    {formatIstDateTime(selected.resolvedAt)}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
