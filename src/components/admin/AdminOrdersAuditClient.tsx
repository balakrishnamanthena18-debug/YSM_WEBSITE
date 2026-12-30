'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type {
  AdminOrdersAuditFilters,
  AdminOrdersAuditPageResult,
  AdminOrdersAuditSummary,
  AdminOrdersFilterOptions,
  AuditOrderRecord,
} from '@/lib/admin/orders-audit';
import {
  formatIstDateTime,
  formatIstParts,
  NOT_RECORDED_LABEL,
} from '@/lib/payments/format-ist';

interface AdminOrdersAuditClientProps {
  summary: AdminOrdersAuditSummary;
  pageData: AdminOrdersAuditPageResult;
  filterOptions: AdminOrdersFilterOptions;
  initialFilters: AdminOrdersAuditFilters;
}

function money(value: number | null, currency = 'INR'): string {
  if (value === null || !Number.isFinite(value)) return NOT_RECORDED_LABEL;
  const prefix = currency.toUpperCase() === 'INR' ? '₹' : `${currency.toUpperCase()} `;
  return `${prefix}${value.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function deliveryLabel(raw?: string | null): string {
  if (raw === 'LIVE_INSTRUCTOR_LED') return 'Live Training';
  if (raw === 'RECORDED_SELF_PACED') return 'E-Learning';
  return raw || NOT_RECORDED_LABEL;
}

function statusBadgeClasses(status: string): string {
  switch (status.toLowerCase()) {
    case 'completed':
      return 'bg-[#E6F4F8] text-[#094860] border-[#0EA5B7]/40';
    case 'pending':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'failed':
    case 'cancelled':
      return 'bg-rose-50 text-rose-800 border-rose-200';
    case 'refunded':
      return 'bg-slate-100 text-slate-700 border-slate-300';
    default:
      return 'bg-slate-50 text-slate-600 border-slate-200';
  }
}

function dotClasses(status: string): string {
  switch (status.toLowerCase()) {
    case 'completed':
      return 'bg-[#0EA5B7]';
    case 'pending':
      return 'bg-amber-500';
    case 'failed':
    case 'cancelled':
      return 'bg-rose-500';
    case 'refunded':
      return 'bg-slate-500';
    default:
      return 'bg-slate-400';
  }
}

interface TimelineStep {
  title: string;
  state: 'completed' | 'pending' | 'failed' | 'not_recorded';
  timestamp: string;
  detail?: string;
}

function buildPaymentTimeline(order: AuditOrderRecord): TimelineStep[] {
  const firstAttempt = order.attempts[0] || null;
  const latestAttempt = order.attempts[order.attempts.length - 1] || null;
  const authorizedAttempt =
    order.attempts.find((a) => a.status === 'authorized' || a.status === 'captured') || null;
  const confirmEmail = order.emailEvents[0] || null;
  const firstRefund = order.refunds[0] || null;

  const steps: TimelineStep[] = [
    {
      title: '1. Order created',
      state: order.createdAt ? 'completed' : 'not_recorded',
      timestamp: formatIstDateTime(order.createdAt),
      detail: `Ref: ${order.orderNumber}`,
    },
    {
      title: '2. Payment attempt initiated',
      state: firstAttempt
        ? firstAttempt.status === 'failed' && order.status !== 'completed'
          ? 'failed'
          : 'completed'
        : order.status === 'pending'
        ? 'pending'
        : 'not_recorded',
      timestamp: firstAttempt ? formatIstDateTime(firstAttempt.createdAt) : NOT_RECORDED_LABEL,
      detail:
        order.attempts.length > 0
          ? `${order.attempts.length} attempt(s) recorded`
          : 'No attempt row recorded',
    },
    {
      title: '3. Razorpay order created',
      state: order.razorpayOrderId ? 'completed' : 'not_recorded',
      timestamp: firstAttempt?.createdAt
        ? formatIstDateTime(firstAttempt.createdAt)
        : NOT_RECORDED_LABEL,
      detail: order.razorpayOrderId || undefined,
    },
    {
      title: '4. Payment authorized',
      state: authorizedAttempt
        ? 'completed'
        : order.status === 'failed' || order.status === 'cancelled'
        ? 'failed'
        : order.status === 'pending'
        ? 'pending'
        : 'not_recorded',
      timestamp: authorizedAttempt?.verifiedAt
        ? formatIstDateTime(authorizedAttempt.verifiedAt)
        : NOT_RECORDED_LABEL,
      detail: authorizedAttempt?.verifiedVia
        ? `Verified via ${authorizedAttempt.verifiedVia}`
        : latestAttempt?.errorDescription || undefined,
    },
    {
      title: '5. Payment captured',
      state: order.paymentCapturedAt
        ? 'completed'
        : order.status === 'failed' || order.status === 'cancelled'
        ? 'failed'
        : order.status === 'pending'
        ? 'pending'
        : 'not_recorded',
      timestamp: formatIstDateTime(order.paymentCapturedAt),
      detail: order.razorpayPaymentId || undefined,
    },
    {
      title: '6. Enrollment activated',
      state:
        order.enrollmentStatus === 'active'
          ? 'completed'
          : order.status === 'completed'
          ? 'pending'
          : order.status === 'failed' || order.status === 'cancelled'
          ? 'failed'
          : 'not_recorded',
      timestamp: formatIstDateTime(order.enrolledAt),
      detail:
        order.enrollmentStatus === 'active'
          ? 'Active in student portal'
          : `Status: ${order.enrollmentStatus}`,
    },
    {
      title: '7. Confirmation email queued',
      state: confirmEmail
        ? 'completed'
        : order.status === 'completed'
        ? 'not_recorded'
        : 'not_recorded',
      timestamp: confirmEmail ? formatIstDateTime(confirmEmail.createdAt) : NOT_RECORDED_LABEL,
      detail: confirmEmail ? `Outbox status: ${confirmEmail.status}` : 'No outbox record linked',
    },
    {
      title: '8. Confirmation email sent',
      state:
        confirmEmail?.status === 'sent' && confirmEmail.sentAt
          ? 'completed'
          : confirmEmail?.status === 'failed'
          ? 'failed'
          : confirmEmail?.status === 'pending' || confirmEmail?.status === 'processing'
          ? 'pending'
          : 'not_recorded',
      timestamp: confirmEmail?.sentAt ? formatIstDateTime(confirmEmail.sentAt) : NOT_RECORDED_LABEL,
      detail:
        confirmEmail?.status === 'sent'
          ? 'Verified sent via SMTP outbox'
          : confirmEmail
          ? 'Not yet verified sent'
          : 'Not verified via outbox',
    },
  ];

  if (firstRefund || order.status === 'refunded') {
    steps.push({
      title: '9. Refund processed / recorded',
      state: firstRefund ? 'completed' : 'pending',
      timestamp: firstRefund ? formatIstDateTime(firstRefund.createdAt) : NOT_RECORDED_LABEL,
      detail: firstRefund
        ? `${money(firstRefund.amount, order.currency)} • Ref: ${firstRefund.id}`
        : 'Refund status flagged on order',
    });
  }

  return steps;
}

export function AdminOrdersAuditClient({
  summary,
  pageData,
  filterOptions,
  initialFilters,
}: AdminOrdersAuditClientProps) {
  const router = useRouter();
  const [search, setSearch] = useState(initialFilters.search || '');
  const [status, setStatus] = useState(initialFilters.status || '');
  const [dateFrom, setDateFrom] = useState(initialFilters.dateFrom || '');
  const [dateTo, setDateTo] = useState(initialFilters.dateTo || '');
  const [paymentMethod, setPaymentMethod] = useState(initialFilters.paymentMethod || '');
  const [courseId, setCourseId] = useState(initialFilters.courseId || '');
  const [deliveryType, setDeliveryType] = useState(initialFilters.deliveryType || '');
  const [pageSize, setPageSize] = useState(String(pageData.pageSize || 25));

  const [selectedOrder, setSelectedOrder] = useState<AuditOrderRecord | null>(null);
  const [downloadingPdfId, setDownloadingPdfId] = useState<string | null>(null);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedOrder(null);
    };
    if (selectedOrder) {
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }
  }, [selectedOrder]);

  const buildQueryString = (overrides?: Partial<Record<string, string | number>>) => {
    const params = new URLSearchParams();
    const values: Record<string, string | number | undefined> = {
      search: search.trim(),
      status,
      dateFrom,
      dateTo,
      paymentMethod,
      courseId,
      deliveryType,
      pageSize,
      page: 1,
      ...overrides,
    };
    for (const [k, v] of Object.entries(values)) {
      if (v !== undefined && String(v).trim() !== '') {
        params.set(k, String(v).trim());
      }
    }
    return params.toString();
  };

  const applyFilters = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const qs = buildQueryString({ page: 1 });
    router.push(qs ? `/admin/orders?${qs}` : '/admin/orders');
  };

  const clearFilters = () => {
    setSearch('');
    setStatus('');
    setDateFrom('');
    setDateTo('');
    setPaymentMethod('');
    setCourseId('');
    setDeliveryType('');
    setPageSize('25');
    router.push('/admin/orders');
  };

  const goToPage = (targetPage: number) => {
    const qs = buildQueryString({ page: targetPage });
    router.push(`/admin/orders?${qs}`);
  };

  const activeFilterChips: Array<{ label: string; clear: () => void }> = [];
  if (initialFilters.search) {
    activeFilterChips.push({
      label: `Search: ${initialFilters.search}`,
      clear: () => {
        setSearch('');
        router.push(`/admin/orders?${buildQueryString({ search: '', page: 1 })}`);
      },
    });
  }
  if (initialFilters.status) {
    activeFilterChips.push({
      label: `Status: ${initialFilters.status}`,
      clear: () => {
        setStatus('');
        router.push(`/admin/orders?${buildQueryString({ status: '', page: 1 })}`);
      },
    });
  }
  if (initialFilters.dateFrom) {
    activeFilterChips.push({
      label: `From: ${initialFilters.dateFrom}`,
      clear: () => {
        setDateFrom('');
        router.push(`/admin/orders?${buildQueryString({ dateFrom: '', page: 1 })}`);
      },
    });
  }
  if (initialFilters.dateTo) {
    activeFilterChips.push({
      label: `To: ${initialFilters.dateTo}`,
      clear: () => {
        setDateTo('');
        router.push(`/admin/orders?${buildQueryString({ dateTo: '', page: 1 })}`);
      },
    });
  }
  if (initialFilters.paymentMethod) {
    activeFilterChips.push({
      label: `Method: ${initialFilters.paymentMethod.toUpperCase()}`,
      clear: () => {
        setPaymentMethod('');
        router.push(`/admin/orders?${buildQueryString({ paymentMethod: '', page: 1 })}`);
      },
    });
  }
  if (initialFilters.courseId) {
    const match = filterOptions.courses.find((c) => c.id === initialFilters.courseId);
    activeFilterChips.push({
      label: `Course: ${match?.title || initialFilters.courseId}`,
      clear: () => {
        setCourseId('');
        router.push(`/admin/orders?${buildQueryString({ courseId: '', page: 1 })}`);
      },
    });
  }
  if (initialFilters.deliveryType) {
    activeFilterChips.push({
      label: `Mode: ${deliveryLabel(initialFilters.deliveryType)}`,
      clear: () => {
        setDeliveryType('');
        router.push(`/admin/orders?${buildQueryString({ deliveryType: '', page: 1 })}`);
      },
    });
  }

  const handleExportCsv = async () => {
    if (exportingCsv) return;
    setExportingCsv(true);
    setToast(null);
    try {
      const qs = buildQueryString({ page: 1 });
      const res = await fetch(`/api/admin/orders/export${qs ? `?${qs}` : ''}`, {
        method: 'GET',
        credentials: 'same-origin',
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body?.error || 'CSV export failed.');
      }
      const totalMatched = Number(res.headers.get('X-Export-Total-Matched') || '0');
      const rowsIncluded = Number(res.headers.get('X-Export-Rows-Included') || '0');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `YSM-Infotech-Orders-Audit-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      if (totalMatched > rowsIncluded && rowsIncluded > 0) {
        setToast({
          type: 'ok',
          text: `CSV exported ${rowsIncluded} of ${totalMatched} matched orders (current limit: 100 rows per export). Narrow filters or date range to export remaining records.`,
        });
      } else {
        setToast({
          type: 'ok',
          text: `CSV audit report exported (${rowsIncluded || totalMatched} order(s)).`,
        });
      }
    } catch (err) {
      setToast({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to export CSV.',
      });
    } finally {
      setExportingCsv(false);
    }
  };

  const handleDownloadPdf = async (order: AuditOrderRecord) => {
    if (downloadingPdfId) return;
    setDownloadingPdfId(order.id);
    setToast(null);
    try {
      const res = await fetch(`/api/learning/orders/${encodeURIComponent(order.id)}/receipt`, {
        method: 'GET',
        credentials: 'same-origin',
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body?.error || 'Receipt PDF unavailable for this order.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const safeRef = order.orderNumber.replace(/[^A-Za-z0-9-_]/g, '');
      a.href = url;
      a.download = `YSM-Infotech-Receipt-${safeRef}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setToast({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to download PDF receipt.',
      });
    } finally {
      setDownloadingPdfId(null);
    }
  };

  const summaryCards = [
    { label: 'Total Orders', value: summary.totalOrders.toLocaleString('en-IN'), tone: 'navy' },
    { label: 'Completed Orders', value: summary.completedOrders.toLocaleString('en-IN'), tone: 'teal' },
    { label: 'Pending Payments', value: summary.pendingOrders.toLocaleString('en-IN'), tone: 'amber' },
    { label: 'Failed / Cancelled', value: (summary.failedOrders + summary.cancelledOrders).toLocaleString('en-IN'), tone: 'rose' },
    { label: 'Refunded Orders', value: summary.refundedOrders.toLocaleString('en-IN'), tone: 'slate' },
    { label: 'Realized Revenue', value: money(summary.totalRealizedRevenue), tone: 'primary' },
    { label: 'Discounts Given', value: money(summary.totalDiscountsGiven), tone: 'teal' },
    { label: 'Total Refunded', value: money(summary.totalRefundAmount), tone: 'slate' },
  ];

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-[#D7E7ED]">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="w-2 h-2 rounded-full bg-[#0EA5B7]" />
            <span className="font-mono text-[11px] font-bold text-[#094860] uppercase tracking-wider">
              Financial Audit Centre
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#082F3A] tracking-tight">
            Orders &amp; Financial Transactions
          </h1>
          <p className="text-xs sm:text-[13px] text-[#4C6670] mt-1">
            Historical checkout snapshots, captured Razorpay payments, refunds, and downloadable receipts (Asia/Kolkata IST).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={exportingCsv}
            className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-[#094860] hover:bg-[#073649] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
          >
            <span>{exportingCsv ? 'Exporting...' : 'Export CSV (Excel)'}</span>
          </button>
        </div>
      </div>

      {/* Revenue Distinction Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 bg-[#082F3A] text-white rounded-2xl p-4 sm:p-5">
        <div>
          <span className="text-[10px] font-mono uppercase tracking-wider text-sky-200 block">
            Gross Order Value
          </span>
          <span className="text-base sm:text-lg font-bold tabular-nums">{money(summary.grossOrderValue)}</span>
        </div>
        <div>
          <span className="text-[10px] font-mono uppercase tracking-wider text-[#22D3EE] block">
            Realized Revenue (Captured)
          </span>
          <span className="text-base sm:text-lg font-bold text-[#22D3EE] tabular-nums">
            {money(summary.totalRealizedRevenue)}
          </span>
        </div>
        <div>
          <span className="text-[10px] font-mono uppercase tracking-wider text-amber-200 block">
            Pending Value (Excluded)
          </span>
          <span className="text-base sm:text-lg font-bold text-amber-200 tabular-nums">
            {money(summary.pendingValue)}
          </span>
        </div>
        <div>
          <span className="text-[10px] font-mono uppercase tracking-wider text-slate-300 block">
            Refunded Amount
          </span>
          <span className="text-base sm:text-lg font-bold tabular-nums">{money(summary.totalRefundAmount)}</span>
        </div>
      </div>

      {/* 8 Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {summaryCards.map((card) => (
          <div
            key={card.label}
            className="bg-white rounded-xl border border-[#D7E7ED] p-3.5 sm:p-4 shadow-2xs"
          >
            <span className="text-[10.5px] font-mono uppercase tracking-wide text-[#556D76] block">
              {card.label}
            </span>
            <span
              className={`text-lg sm:text-xl font-extrabold tabular-nums mt-1 block ${
                card.tone === 'primary'
                  ? 'text-[#094860]'
                  : card.tone === 'teal'
                  ? 'text-[#0EA5B7]'
                  : card.tone === 'amber'
                  ? 'text-amber-700'
                  : card.tone === 'rose'
                  ? 'text-rose-700'
                  : card.tone === 'slate'
                  ? 'text-slate-700'
                  : 'text-[#082F3A]'
              }`}
            >
              {card.value}
            </span>
          </div>
        ))}
      </div>

      {toast && (
        <div
          role="status"
          className={`rounded-xl px-4 py-2.5 text-xs font-medium border ${
            toast.type === 'ok'
              ? 'bg-[#E6F4F8] border-[#0EA5B7]/30 text-[#094860]'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {toast.text}
        </div>
      )}

      {/* Search & Filter Bar */}
      <form
        onSubmit={applyFilters}
        className="bg-white rounded-2xl border border-[#D7E7ED] p-4 space-y-3"
      >
        <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-3">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Order ref, name, email, Razorpay ID..."
            aria-label="Search orders"
            className="h-9 px-3 rounded-lg border border-[#D7E7ED] text-xs text-[#082F3A] focus:outline-none focus:border-[#094860] lg:col-span-2"
          />
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            aria-label="Filter by status"
            className="h-9 px-3 rounded-lg border border-[#D7E7ED] text-xs text-[#082F3A] bg-white"
          >
            <option value="">All Statuses</option>
            <option value="completed">Completed</option>
            <option value="pending">Pending</option>
            <option value="failed">Failed</option>
            <option value="cancelled">Cancelled</option>
            <option value="refunded">Refunded</option>
          </select>
          <select
            value={paymentMethod}
            onChange={(e) => setPaymentMethod(e.target.value)}
            aria-label="Filter by payment method"
            className="h-9 px-3 rounded-lg border border-[#D7E7ED] text-xs text-[#082F3A] bg-white"
          >
            <option value="">All Payment Methods</option>
            {filterOptions.paymentMethods.map((m) => (
              <option key={m} value={m}>
                {m.toUpperCase()}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="From date"
            className="h-9 px-2.5 rounded-lg border border-[#D7E7ED] text-xs text-[#082F3A]"
          />
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="To date"
            className="h-9 px-2.5 rounded-lg border border-[#D7E7ED] text-xs text-[#082F3A]"
          />
          <select
            value={courseId}
            onChange={(e) => setCourseId(e.target.value)}
            aria-label="Filter by course"
            className="h-9 px-2.5 rounded-lg border border-[#D7E7ED] text-xs text-[#082F3A] bg-white"
          >
            <option value="">All Courses</option>
            {filterOptions.courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
          <select
            value={deliveryType}
            onChange={(e) => setDeliveryType(e.target.value)}
            aria-label="Filter by delivery mode"
            className="h-9 px-2.5 rounded-lg border border-[#D7E7ED] text-xs text-[#082F3A] bg-white"
          >
            <option value="">All Modes</option>
            <option value="RECORDED_SELF_PACED">E-Learning</option>
            <option value="LIVE_INSTRUCTOR_LED">Live Training</option>
          </select>
          <select
            value={pageSize}
            onChange={(e) => setPageSize(e.target.value)}
            aria-label="Page size"
            className="h-9 px-2.5 rounded-lg border border-[#D7E7ED] text-xs text-[#082F3A] bg-white"
          >
            <option value="10">10 / page</option>
            <option value="25">25 / page</option>
            <option value="50">50 / page</option>
            <option value="100">100 / page</option>
          </select>
          <div className="flex items-center gap-2">
            <button
              type="submit"
              className="flex-1 h-9 rounded-lg bg-[#094860] hover:bg-[#073649] text-white text-xs font-semibold cursor-pointer"
            >
              Apply
            </button>
            <button
              type="button"
              onClick={clearFilters}
              className="h-9 px-3 rounded-lg border border-[#D7E7ED] text-xs font-semibold text-[#4C6670] hover:bg-[#F2F8FA] cursor-pointer"
            >
              Clear
            </button>
          </div>
        </div>

        {activeFilterChips.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {activeFilterChips.map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={chip.clear}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#E6F4F8] border border-[#0EA5B7]/30 text-[11px] font-medium text-[#094860] cursor-pointer"
              >
                <span>{chip.label}</span>
                <span aria-hidden="true">&times;</span>
              </button>
            ))}
          </div>
        )}
      </form>

      {/* Orders Table */}
      <div className="space-y-1.5">
        <p className="text-[11px] font-mono text-[#556D76] lg:hidden">
          Swipe horizontally to view all columns &amp; View Details &rarr;
        </p>
        <div className="overflow-x-auto bg-white rounded-2xl border border-[#D7E7ED] shadow-2xs">
        <table className="w-full text-xs text-left min-w-[920px]">
          <thead className="bg-[#F2F8FA] text-[#4C6670] font-mono uppercase text-[10px] border-b border-[#D7E7ED]">
            <tr>
              <th className="py-3 px-4">Order ID &amp; Date (IST)</th>
              <th className="py-3 px-4">Customer</th>
              <th className="py-3 px-4">Items Enrolled</th>
              <th className="py-3 px-4">Amount &amp; Pricing</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4">Payment Method</th>
              <th className="py-3 px-4">Enrollment</th>
              <th className="py-3 px-4 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E3EEF2]">
            {pageData.items.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-10 text-center text-xs text-[#4C6670]">
                  No orders matched your current filters.
                </td>
              </tr>
            ) : (
              pageData.items.map((order) => {
                const dt = formatIstParts(order.createdAt);
                const cap = formatIstParts(order.paymentCapturedAt);
                return (
                  <tr
                    key={order.id}
                    className="hover:bg-[#F8FCFD] transition-colors align-top"
                  >
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div className="font-mono font-bold text-[#082F3A] whitespace-nowrap">
                        {order.orderNumber}
                      </div>
                      <div className="text-[11px] font-mono text-[#4C6670] mt-0.5">
                        {dt.date}
                      </div>
                      {dt.time && (
                        <div className="text-[10.5px] font-mono text-[#556D76]">
                          {dt.time}
                        </div>
                      )}
                    </td>

                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-[#082F3A]">
                        {order.studentName}
                      </div>
                      <div className="text-[11px] font-mono text-[#4C6670] break-all">
                        {order.studentEmail || NOT_RECORDED_LABEL}
                      </div>
                    </td>

                    <td className="py-3.5 px-4">
                      <div className="font-medium text-[#082F3A] max-w-[200px]">
                        {order.items.length > 1
                          ? `${order.items.length} Courses`
                          : order.courseTitle}
                      </div>
                      <div className="text-[10.5px] text-[#556D76]">
                        {deliveryLabel(order.deliveryType)}
                      </div>
                    </td>

                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div className="font-bold text-[#082F3A] tabular-nums">
                        {money(order.pricing.finalPayableAmount, order.currency)}
                      </div>
                      {order.pricing.originalMrpTotal !== null && (
                        <div className="text-[10.5px] font-mono text-[#556D76] line-through tabular-nums">
                          MRP {money(order.pricing.originalMrpTotal, order.currency)}
                        </div>
                      )}
                      {order.pricing.totalDiscount > 0 && (
                        <div className="text-[10.5px] font-mono text-[#094860] tabular-nums">
                          -{money(order.pricing.totalDiscount, order.currency)}
                        </div>
                      )}
                      {order.pricing.capturedPaymentAmount !== null && (
                        <div className="text-[10px] font-mono text-[#0EA5B7] mt-0.5 tabular-nums">
                          Paid {money(order.pricing.capturedPaymentAmount, order.currency)}
                        </div>
                      )}
                    </td>

                    <td className="py-3.5 px-4">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-mono font-bold uppercase border ${statusBadgeClasses(order.status)}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${dotClasses(order.status)}`} />
                        {order.status}
                      </span>
                      {cap.recorded && (
                        <div className="text-[10px] font-mono text-[#556D76] mt-1">
                          Cap: {cap.date}
                        </div>
                      )}
                    </td>

                    <td className="py-3.5 px-4">
                      <div className="font-medium text-[#082F3A]">
                        {order.paymentMethod ? order.paymentMethod.toUpperCase() : NOT_RECORDED_LABEL}
                      </div>
                      <div className="text-[10.5px] text-[#556D76]">Razorpay</div>
                    </td>

                    <td className="py-3.5 px-4">
                      <span className="font-mono text-[10.5px] uppercase text-[#094860] font-semibold">
                        {order.enrollmentStatus.replace('_', ' ')}
                      </span>
                    </td>

                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setSelectedOrder(order)}
                        className="px-3 py-1.5 rounded-lg border border-[#D7E7ED] bg-white hover:border-[#094860] text-[#094860] font-semibold text-[11px] cursor-pointer transition-colors"
                      >
                        View Details
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      </div>

      {/* Pagination */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#4C6670]">
        <div className="font-mono">
          Showing {pageData.items.length} of {pageData.total} order(s) &bull; Page {pageData.page} of {pageData.totalPages}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={pageData.page <= 1}
            onClick={() => goToPage(pageData.page - 1)}
            className="px-3 py-1.5 rounded-lg border border-[#D7E7ED] bg-white font-semibold disabled:opacity-40 cursor-pointer"
          >
            &larr; Previous
          </button>
          <button
            type="button"
            disabled={pageData.page >= pageData.totalPages}
            onClick={() => goToPage(pageData.page + 1)}
            className="px-3 py-1.5 rounded-lg border border-[#D7E7ED] bg-white font-semibold disabled:opacity-40 cursor-pointer"
          >
            Next &rarr;
          </button>
        </div>
      </div>

      {/* Order Details Slide-Over Drawer */}
      {selectedOrder && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#082F3A]/45 backdrop-blur-[1px]"
          onClick={() => setSelectedOrder(null)}
          role="dialog"
          aria-modal="true"
          aria-label={`Order details ${selectedOrder.orderNumber}`}
        >
          <div
            className="w-full max-w-2xl bg-white h-full overflow-y-auto shadow-2xl border-l border-[#D7E7ED] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drawer Header */}
            <div className="sticky top-0 z-10 bg-[#082F3A] text-white px-6 py-4 flex items-start justify-between gap-4 border-b-2 border-[#0EA5B7]">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-wider text-[#22D3EE]">
                  Order Audit Details
                </p>
                <h2 className="text-lg font-bold font-mono mt-0.5">
                  {selectedOrder.orderNumber}
                </h2>
                <p className="text-[11px] text-sky-100 mt-0.5">
                  Created {formatIstDateTime(selectedOrder.createdAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                aria-label="Close drawer"
                className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white text-lg leading-none cursor-pointer"
              >
                &times;
              </button>
            </div>

            <div className="p-6 space-y-6 text-xs">
              {/* A. Order Information */}
              <section className="space-y-2.5">
                <h3 className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-[#094860]">
                  A. Order Information
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-xl bg-[#F2F8FA] border border-[#D7E7ED]">
                  <div><span className="text-[#556D76] block">Order Reference</span><strong className="font-mono text-[#082F3A]">{selectedOrder.orderNumber}</strong></div>
                  <div><span className="text-[#556D76] block">Internal Order ID</span><strong className="font-mono text-[#082F3A] break-all">{selectedOrder.id}</strong></div>
                  <div><span className="text-[#556D76] block">Order Created</span><strong className="text-[#082F3A]">{formatIstDateTime(selectedOrder.createdAt)}</strong></div>
                  <div><span className="text-[#556D76] block">Last Updated</span><strong className="text-[#082F3A]">{formatIstDateTime(selectedOrder.updatedAt)}</strong></div>
                  <div><span className="text-[#556D76] block">Order Status</span><strong className="uppercase text-[#094860]">{selectedOrder.status}</strong></div>
                  <div><span className="text-[#556D76] block">Currency</span><strong className="text-[#082F3A]">{selectedOrder.currency}</strong></div>
                </div>
              </section>

              {/* B. Customer Information */}
              <section className="space-y-2.5">
                <h3 className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-[#094860]">
                  B. Customer Information
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-xl bg-[#F2F8FA] border border-[#D7E7ED]">
                  <div><span className="text-[#556D76] block">Student Name</span><strong className="text-[#082F3A]">{selectedOrder.studentName}</strong></div>
                  <div><span className="text-[#556D76] block">Registered Email</span><strong className="font-mono text-[#082F3A] break-all">{selectedOrder.studentEmail || NOT_RECORDED_LABEL}</strong></div>
                  <div><span className="text-[#556D76] block">Student Account ID</span><strong className="font-mono text-[#082F3A] break-all">{selectedOrder.userId}</strong></div>
                  <div><span className="text-[#556D76] block">Enrollment Status</span><strong className="uppercase text-[#094860]">{selectedOrder.enrollmentStatus.replace('_', ' ')}</strong></div>
                </div>
              </section>

              {/* C. Course Information */}
              <section className="space-y-2.5">
                <h3 className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-[#094860]">
                  C. Course Information
                </h3>
                <div className="space-y-2.5">
                  {selectedOrder.items.length > 0 ? (
                    selectedOrder.items.map((it) => (
                      <div key={it.id} className="p-4 rounded-xl border border-[#D7E7ED] bg-white space-y-2">
                        <div className="flex flex-wrap justify-between gap-2">
                          <div>
                            <div className="font-bold text-sm text-[#082F3A]">{it.courseTitle}</div>
                            <div className="font-mono text-[10.5px] text-[#556D76]">
                              {it.courseId} &bull; {deliveryLabel(it.deliveryType)}
                            </div>
                          </div>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase bg-[#E6F4F8] text-[#094860] h-fit">
                            {it.enrollmentStatus || 'pending'}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#E3EEF2] font-mono text-[11px]">
                          <div><span className="text-[#556D76] block">MRP</span>{money(it.unitPrice, selectedOrder.currency)}</div>
                          <div><span className="text-[#556D76] block">Course Disc.</span>-{money(it.discountAmount, selectedOrder.currency)}</div>
                          <div className="text-right"><span className="text-[#556D76] block">Final</span><strong>{money(it.finalPrice, selectedOrder.currency)}</strong></div>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="p-4 rounded-xl border border-[#D7E7ED] bg-white">
                      <div className="font-bold text-sm text-[#082F3A]">{selectedOrder.courseTitle}</div>
                      <div className="text-[11px] text-[#556D76] mt-0.5">
                        {selectedOrder.courseId} &bull; {deliveryLabel(selectedOrder.deliveryType)} &bull; Itemized snapshot: {NOT_RECORDED_LABEL}
                      </div>
                    </div>
                  )}
                </div>
              </section>

              {/* Financial Summary */}
              <section className="space-y-2.5">
                <h3 className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-[#094860]">
                  Financial Breakdown (Historical Snapshot)
                </h3>
                <div className="rounded-xl border border-[#D7E7ED] overflow-hidden divide-y divide-[#E3EEF2]">
                  <div className="px-4 py-2.5 flex justify-between"><span>Original MRP</span><strong className="font-mono">{money(selectedOrder.pricing.originalMrpTotal, selectedOrder.currency)}</strong></div>
                  <div className="px-4 py-2.5 flex justify-between"><span>Course Discount</span><strong className="font-mono text-[#094860]">{selectedOrder.pricing.courseDiscountTotal !== null ? `-${money(selectedOrder.pricing.courseDiscountTotal, selectedOrder.currency)}` : NOT_RECORDED_LABEL}</strong></div>
                  <div className="px-4 py-2.5 flex justify-between"><span>Subtotal After Course Discount</span><strong className="font-mono">{money(selectedOrder.pricing.subtotalAfterCourseDiscount, selectedOrder.currency)}</strong></div>
                  <div className="px-4 py-2.5 flex justify-between"><span>Coupon Discount{selectedOrder.pricing.couponCode ? ` (${selectedOrder.pricing.couponCode})` : ''}</span><strong className="font-mono text-[#094860]">-{money(selectedOrder.pricing.couponDiscount, selectedOrder.currency)}</strong></div>
                  <div className="px-4 py-2.5 flex justify-between bg-[#EBF6F9]"><span className="font-semibold text-[#082F3A]">Total Savings</span><strong className="font-mono text-[#094860]">-{money(selectedOrder.pricing.totalDiscount, selectedOrder.currency)}</strong></div>
                  <div className="px-4 py-2.5 flex justify-between"><span>Final Payable</span><strong className="font-mono">{money(selectedOrder.pricing.finalPayableAmount, selectedOrder.currency)}</strong></div>
                  <div className="px-4 py-3 flex justify-between bg-[#082F3A] text-white"><span className="font-semibold uppercase text-[11px]">Actual Captured Payment</span><strong className="font-mono text-[#22D3EE]">{selectedOrder.pricing.capturedPaymentAmount !== null ? money(selectedOrder.pricing.capturedPaymentAmount, selectedOrder.currency) : NOT_RECORDED_LABEL}</strong></div>
                </div>
              </section>

              {/* D. Payment Information */}
              <section className="space-y-2.5">
                <h3 className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-[#094860]">
                  D. Payment Information
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-xl bg-[#F2F8FA] border border-[#D7E7ED]">
                  <div><span className="text-[#556D76] block">Gateway</span><strong className="text-[#082F3A]">Razorpay</strong></div>
                  <div><span className="text-[#556D76] block">Payment Method</span><strong className="text-[#082F3A]">{selectedOrder.paymentMethod ? selectedOrder.paymentMethod.toUpperCase() : NOT_RECORDED_LABEL}</strong></div>
                  <div><span className="text-[#556D76] block">Razorpay Order ID</span><strong className="font-mono text-[#082F3A] break-all">{selectedOrder.razorpayOrderId || NOT_RECORDED_LABEL}</strong></div>
                  <div><span className="text-[#556D76] block">Razorpay Payment ID</span><strong className="font-mono text-[#082F3A] break-all">{selectedOrder.razorpayPaymentId || NOT_RECORDED_LABEL}</strong></div>
                  <div><span className="text-[#556D76] block">Capture Timestamp</span><strong className="text-[#082F3A]">{formatIstDateTime(selectedOrder.paymentCapturedAt)}</strong></div>
                  <div><span className="text-[#556D76] block">Gateway Status</span><strong className="uppercase text-[#094860]">{selectedOrder.paymentStatus || NOT_RECORDED_LABEL}</strong></div>
                  <div><span className="text-[#556D76] block">Amount Captured</span><strong className="font-mono text-[#082F3A]">{money(selectedOrder.paymentAmount, selectedOrder.currency)}</strong></div>
                  <div><span className="text-[#556D76] block">Idempotency Ref</span><strong className="font-mono text-[#082F3A] break-all text-[10.5px]">{selectedOrder.idempotencyKey || NOT_RECORDED_LABEL}</strong></div>
                </div>
              </section>

              {/* E. Refund Information (only when relevant) */}
              {(selectedOrder.refunds.length > 0 || selectedOrder.status === 'refunded') && (
                <section className="space-y-2.5">
                  <h3 className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-slate-700">
                    E. Refund Information
                  </h3>
                  <div className="space-y-2">
                    {selectedOrder.refunds.length > 0 ? (
                      selectedOrder.refunds.map((r) => (
                        <div key={r.id} className="p-4 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div><span className="text-[#556D76] block">Refund Reference</span><strong className="font-mono break-all">{r.id}</strong></div>
                          <div><span className="text-[#556D76] block">Refund Amount</span><strong className="font-mono">{money(r.amount, selectedOrder.currency)}</strong></div>
                          <div><span className="text-[#556D76] block">Reason</span><strong>{r.reason || NOT_RECORDED_LABEL}</strong></div>
                          <div><span className="text-[#556D76] block">Recorded Timestamp</span><strong>{formatIstDateTime(r.createdAt)}</strong></div>
                          <div><span className="text-[#556D76] block">Completion Timestamp</span><strong>{NOT_RECORDED_LABEL}</strong></div>
                        </div>
                      ))
                    ) : (
                      <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-[#4C6670]">
                        Order marked refunded; no detailed row found in public.refunds.
                      </div>
                    )}
                  </div>
                </section>
              )}

              {/* Chronological Payment Timeline */}
              <section className="space-y-2.5">
                <h3 className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-[#094860]">
                  Payment &amp; Fulfillment Timeline
                </h3>
                <ol className="space-y-2 border-l-2 border-[#D7E7ED] pl-4 ml-1">
                  {buildPaymentTimeline(selectedOrder).map((step) => (
                    <li key={step.title} className="relative">
                      <span
                        className={`absolute -left-[22px] top-1 w-2.5 h-2.5 rounded-full border-2 border-white ${
                          step.state === 'completed'
                            ? 'bg-[#0EA5B7]'
                            : step.state === 'pending'
                            ? 'bg-amber-500'
                            : step.state === 'failed'
                            ? 'bg-rose-500'
                            : 'bg-slate-300'
                        }`}
                      />
                      <div className="flex flex-wrap justify-between gap-1">
                        <span className="font-semibold text-[#082F3A]">{step.title}</span>
                        <span className="font-mono text-[10.5px] uppercase text-[#556D76]">{step.state.replace('_', ' ')}</span>
                      </div>
                      <div className="text-[11px] font-mono text-[#4C6670]">{step.timestamp}</div>
                      {step.detail && (
                        <div className="text-[11px] text-[#556D76]">{step.detail}</div>
                      )}
                    </li>
                  ))}
                </ol>
              </section>

              {/* F. Receipt Information */}
              <section className="space-y-2.5 pt-2 border-t border-[#D7E7ED]">
                <h3 className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-[#094860]">
                  F. Receipt Information
                </h3>
                <div className="p-4 rounded-xl bg-[#F2F8FA] border border-[#D7E7ED] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="font-mono font-bold text-[#082F3A]">{selectedOrder.receiptNumber}</div>
                    <div className="text-[11px] text-[#4C6670]">
                      Generated on demand from verified order snapshot
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 print:hidden">
                    {selectedOrder.status === 'completed' && (
                      <button
                        type="button"
                        disabled={downloadingPdfId === selectedOrder.id}
                        onClick={() => handleDownloadPdf(selectedOrder)}
                        className="px-4 py-2 rounded-lg bg-[#094860] hover:bg-[#073649] text-white font-semibold cursor-pointer disabled:opacity-60"
                      >
                        {downloadingPdfId === selectedOrder.id ? 'Preparing...' : 'Download PDF'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="px-4 py-2 rounded-lg border border-[#D7E7ED] bg-white hover:bg-[#EBF6F9] font-semibold text-[#082F3A] cursor-pointer"
                    >
                      Print
                    </button>
                  </div>
                </div>
              </section>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
