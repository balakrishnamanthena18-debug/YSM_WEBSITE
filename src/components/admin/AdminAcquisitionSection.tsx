'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import type {
  LifecycleOverviewPayload,
  LifecyclePurchaseStage,
} from '@/lib/admin/lifecycle-analytics';

const STAGE_BADGES: Record<LifecyclePurchaseStage, { label: string; cls: string }> = {
  newly_registered: {
    label: 'Newly Registered',
    cls: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  registered_never_purchased: {
    label: 'Never Purchased',
    cls: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  checkout_initiated: {
    label: 'Checkout Initiated',
    cls: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  payment_failed: {
    label: 'Payment Failed',
    cls: 'bg-red-50 text-red-700 border-red-200',
  },
  payment_pending: {
    label: 'Payment Pending',
    cls: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  successfully_purchased: {
    label: 'Purchased',
    cls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  enrolled: {
    label: 'Enrolled',
    cls: 'bg-[#EBF7F5] text-[#176B68] border-[#16B6B8]/40',
  },
  suspended: {
    label: 'Suspended',
    cls: 'bg-red-50 text-red-700 border-red-200',
  },
};

export function AdminAcquisitionSection({
  initialOverview,
}: {
  initialOverview: LifecycleOverviewPayload;
}) {
  const [overview, setOverview] = useState<LifecycleOverviewPayload>(initialOverview);
  const [datePreset, setDatePreset] = useState<'all' | 'today' | '7d' | '30d' | 'custom'>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [courseId, setCourseId] = useState('all');
  const [paymentStatus, setPaymentStatus] = useState('all');
  const [registrationStatus, setRegistrationStatus] = useState('all');
  const [loading, setLoading] = useState(false);

  const applyFilters = async (overrides?: {
    datePreset?: 'all' | 'today' | '7d' | '30d' | 'custom';
    fromDate?: string;
    toDate?: string;
    courseId?: string;
    paymentStatus?: string;
    registrationStatus?: string;
  }) => {
    const dp = overrides?.datePreset ?? datePreset;
    const fd = overrides?.fromDate ?? fromDate;
    const td = overrides?.toDate ?? toDate;
    const cid = overrides?.courseId ?? courseId;
    const ps = overrides?.paymentStatus ?? paymentStatus;
    const rs = overrides?.registrationStatus ?? registrationStatus;

    setLoading(true);
    try {
      const sp = new URLSearchParams();
      sp.set('datePreset', dp);
      if (dp === 'custom') {
        if (fd) sp.set('fromDate', fd);
        if (td) sp.set('toDate', td);
      }
      if (cid !== 'all') sp.set('courseId', cid);
      if (ps !== 'all') sp.set('paymentStatus', ps);
      if (rs !== 'all') sp.set('registrationStatus', rs);

      const res = await fetch(`/api/admin/lifecycle?${sp.toString()}`, { cache: 'no-store' });
      const data = (await res.json()) as {
        success?: boolean;
        overview?: LifecycleOverviewPayload;
      };
      if (res.ok && data.overview) {
        setOverview(data.overview);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="bg-white rounded-2xl border border-[#E3ECEA] p-6 space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#E3ECEA] pb-4">
        <div>
          <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#176B68] block">
            Lifecycle Funnel &amp; Payment Health
          </span>
          <h2 className="text-lg font-bold text-[#111817]">
            Student Acquisition &amp; Payment Monitoring
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Link
            href="/admin/notifications"
            className="px-3 py-1.5 rounded-lg border border-[#E3ECEA] font-semibold text-[#102B46] hover:bg-[#F8FAFA]"
          >
            Notification Center
          </Link>
          <Link
            href="/admin/payments"
            className="px-3 py-1.5 rounded-lg border border-[#E3ECEA] font-semibold text-[#176B68] hover:bg-[#F8FAFA]"
          >
            Payments &amp; Attempts
          </Link>
          <Link
            href="/admin/students"
            className="px-3 py-1.5 rounded-lg bg-[#102B46] text-white font-semibold hover:bg-[#176B68]"
          >
            Student Directory
          </Link>
        </div>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <select
          value={datePreset}
          onChange={(e) => {
            const val = e.target.value as 'all' | 'today' | '7d' | '30d' | 'custom';
            setDatePreset(val);
            if (val !== 'custom') applyFilters({ datePreset: val });
          }}
          className="px-3 py-2 rounded-lg border border-[#E3ECEA] bg-white text-[#111817]"
        >
          <option value="all">All Time</option>
          <option value="today">Today</option>
          <option value="7d">Last 7 Days</option>
          <option value="30d">Last 30 Days</option>
          <option value="custom">Custom Range</option>
        </select>

        <select
          value={courseId}
          onChange={(e) => {
            const val = e.target.value;
            setCourseId(val);
            applyFilters({ courseId: val });
          }}
          className="px-3 py-2 rounded-lg border border-[#E3ECEA] bg-white text-[#111817]"
        >
          <option value="all">All Courses</option>
          {overview.courses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </select>

        <select
          value={paymentStatus}
          onChange={(e) => {
            const val = e.target.value;
            setPaymentStatus(val);
            applyFilters({ paymentStatus: val });
          }}
          className="px-3 py-2 rounded-lg border border-[#E3ECEA] bg-white text-[#111817]"
        >
          <option value="all">All Payment Statuses</option>
          <option value="captured">Captured Payment</option>
          <option value="failed">Has Failed Attempt</option>
          <option value="pending">Pending / Checkout Initiated</option>
          <option value="none">No Orders Yet</option>
        </select>

        <select
          value={registrationStatus}
          onChange={(e) => {
            const val = e.target.value;
            setRegistrationStatus(val);
            applyFilters({ registrationStatus: val });
          }}
          className="px-3 py-2 rounded-lg border border-[#E3ECEA] bg-white text-[#111817]"
        >
          <option value="all">All Lifecycle Stages</option>
          <option value="newly_registered">Newly Registered</option>
          <option value="registered_never_purchased">Registered — Never Purchased</option>
          <option value="checkout_initiated">Checkout Initiated</option>
          <option value="payment_failed">Payment Failed</option>
          <option value="payment_pending">Payment Pending</option>
          <option value="successfully_purchased">Successfully Purchased</option>
          <option value="enrolled">Enrolled</option>
          <option value="suspended">Suspended</option>
        </select>
      </div>

      {datePreset === 'custom' && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-[#E3ECEA]"
          />
          <span className="text-[#586765]">to</span>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-[#E3ECEA]"
          />
          <button
            type="button"
            onClick={() => applyFilters({ datePreset: 'custom' })}
            className="px-3 py-1.5 rounded-lg bg-[#176B68] text-white font-semibold cursor-pointer"
          >
            Apply Range
          </button>
        </div>
      )}

      {/* Acquisition + Payment KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
        {[
          { label: 'Total Students', val: overview.acquisition.totalRegisteredStudents },
          { label: 'New Today', val: overview.acquisition.newToday },
          { label: 'New (7d / 30d)', val: `${overview.acquisition.newLast7Days} / ${overview.acquisition.newLast30Days}` },
          { label: 'Never Purchased', val: overview.acquisition.registeredNeverPurchased },
          { label: 'Incomplete Checkout', val: overview.acquisition.checkoutInitiatedNotCompleted },
          { label: 'First-Time Buyers', val: overview.acquisition.firstTimePurchasers },
          { label: 'Pending Orders', val: overview.payments.pendingPayments },
          { label: 'Failed Attempts', val: overview.payments.failedPaymentAttempts },
          { label: 'Captured Payments', val: overview.payments.capturedPayments },
          { label: 'Refunded Payments', val: overview.payments.refundedPayments },
          { label: 'Open Support', val: overview.payments.openSupportRequests },
        ].map((k) => (
          <div key={k.label} className="rounded-xl border border-[#E3ECEA] bg-[#F8FAFA] p-3">
            <span className="text-[10px] font-mono uppercase text-[#586765] block">
              {k.label}
            </span>
            <span className="text-lg font-bold text-[#111817] mt-0.5 block">
              {loading ? '...' : k.val}
            </span>
          </div>
        ))}
      </div>

      {/* Filtered Lifecycle Table */}
      <div className="overflow-x-auto border border-[#E3ECEA] rounded-xl">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[#E3ECEA] bg-[#F8FAFA] text-[11px] font-mono uppercase text-[#586765]">
              <th className="py-2.5 px-3">Student</th>
              <th className="py-2.5 px-3">Registered</th>
              <th className="py-2.5 px-3">Lifecycle Stage</th>
              <th className="py-2.5 px-3">Orders / Failed</th>
              <th className="py-2.5 px-3">Enrollments</th>
              <th className="py-2.5 px-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F0F4F3]">
            {overview.students.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-6 text-center text-[#586765]">
                  No students match the selected lifecycle filters.
                </td>
              </tr>
            ) : (
              overview.students.slice(0, 12).map((s) => {
                const badge = STAGE_BADGES[s.stage];
                return (
                  <tr key={s.id} className="hover:bg-[#FAF8F4]/60">
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-[#111817]">{s.name}</div>
                      <div className="text-[11px] text-[#586765]">{s.email}</div>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[#586765]">
                      {new Date(s.registeredAt).toLocaleDateString('en-IN')}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold border ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-[#111817]">
                      {s.ordersCount} orders &bull; {s.failedAttemptsCount} failed
                    </td>
                    <td className="py-2.5 px-3 text-[#176B68] font-semibold">
                      {s.activeEnrollmentsCount} active
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <Link
                        href={`/admin/students/${s.id}`}
                        className="font-semibold text-[#176B68] hover:underline"
                      >
                        Student 360 &rarr;
                      </Link>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
