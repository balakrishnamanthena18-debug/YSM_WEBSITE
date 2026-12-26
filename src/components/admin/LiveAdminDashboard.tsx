'use client';

import React, { useState, useEffect, useRef, useCallback, useSyncExternalStore } from 'react';
import Link from 'next/link';
import type { Order, User, Course, AuditLog, Enrollment } from '@/lib/db/schema';
import type { LifecycleOverviewPayload } from '@/lib/admin/lifecycle-analytics';
import { AdminAcquisitionSection } from '@/components/admin/AdminAcquisitionSection';

const emptySubscribe = () => () => {};

export interface DashboardEnrollment extends Enrollment {
  studentName?: string;
  courseTitle?: string;
  studentEmail?: string;
}

export interface AdminDashboardStats {
  totalStudents: number;
  totalInstructors: number;
  totalPublishedCourses: number;
  totalDraftCourses: number;
  totalEnrollments: number;
  totalOrders: number;
  completedOrdersCount: number;
  pendingOrdersCount: number;
  totalRevenue: number;
  recentOrders: Order[];
  recentEnrollments: DashboardEnrollment[];
  recentAuditLogs: AuditLog[];
}

interface LiveAdminDashboardProps {
  initialStats: AdminDashboardStats;
  initialUsers?: User[];
  initialCourses?: Course[];
  initialLifecycleOverview?: LifecycleOverviewPayload;
}

export function LiveAdminDashboard({
  initialStats,
  initialUsers = [],
  initialCourses = [],
  initialLifecycleOverview,
}: LiveAdminDashboardProps) {
  const [stats, setStats] = useState<AdminDashboardStats>(initialStats);
  const [users] = useState<User[]>(initialUsers);
  const [courses] = useState<Course[]>(initialCourses);
  const [isFetching, setIsFetching] = useState(false);
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [syncStatus, setSyncStatus] = useState<'live' | 'paused' | 'error'>('live');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isFetchingRef = useRef(false);
  const pollTimerRef = useRef<NodeJS.Timeout | null>(null);

  const fetchLatestStats = useCallback(async (isManual = false) => {
    if (isFetchingRef.current) return;
    isFetchingRef.current = true;
    setIsFetching(true);

    try {
      const res = await fetch('/api/admin/dashboard/stats', {
        method: 'GET',
        headers: { 'Cache-Control': 'no-cache' },
      });

      if (!res.ok) {
        throw new Error(`Server returned HTTP ${res.status}`);
      }

      const data = await res.json();
      if (data.success && data.stats) {
        setStats(data.stats);
        setLastUpdated(new Date());
        setSyncStatus('live');
        setErrorMessage(null);
      } else {
        throw new Error(data.error || 'Failed to parse live stats payload.');
      }
    } catch (err: unknown) {
      console.warn('Dashboard live-sync update failed:', err);
      setSyncStatus('error');
      setErrorMessage(
        isManual
          ? 'Failed to refresh from database. Reconnecting...'
          : 'Live update paused: Database connection interrupted. Retrying automatically...'
      );
    } finally {
      isFetchingRef.current = false;
      setIsFetching(false);
    }
  }, []);

  // Adaptive Polling Lifecycle:
  // - Runs every 30s while the tab is active/visible
  // - Pauses immediately when the tab is hidden
  // - Immediately triggers a fresh fetch when the tab becomes visible again
  useEffect(() => {
    const initTimer = setTimeout(() => {
      setLastUpdated(new Date());
    }, 0);

    const startPolling = () => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
      pollTimerRef.current = setInterval(() => {
        if (!document.hidden && !isFetchingRef.current) {
          fetchLatestStats();
        }
      }, 30000);
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        setSyncStatus('paused');
      } else {
        setSyncStatus('live');
        fetchLatestStats();
        startPolling();
      }
    };

    startPolling();
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearTimeout(initTimer);
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [fetchLatestStats]);

  return (
    <div className="p-6 sm:p-10 text-left space-y-8">
      {/* Non-disruptive Error Notification Banner */}
      {errorMessage && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-center justify-between gap-3 shadow-2xs">
          <div className="flex items-center gap-2.5">
            <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
            <span className="font-medium">{errorMessage}</span>
          </div>
          <button
            onClick={() => fetchLatestStats(true)}
            disabled={isFetching}
            className="text-[11px] font-bold underline hover:text-amber-950 cursor-pointer disabled:opacity-50"
          >
            Retry Now
          </button>
        </div>
      )}

      {/* Page Header with Real-Time Operational Indicators */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[#E3ECEA]">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <span className="font-mono text-xs font-bold text-[#176B68] uppercase tracking-wider block">
              EXECUTIVE CONTROL CENTER
            </span>

            {/* Subtle Live Sync Status Pill */}
            <div className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase tracking-wider border shadow-2xs">
              {syncStatus === 'live' && (
                <>
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  <span className="text-emerald-700 bg-emerald-50/50">LIVE (5s AUTO-SYNC)</span>
                </>
              )}
              {syncStatus === 'paused' && (
                <>
                  <span className="w-2 h-2 rounded-full bg-amber-400" />
                  <span className="text-amber-700 bg-amber-50/50">SYNC PAUSED (TAB INACTIVE)</span>
                </>
              )}
              {syncStatus === 'error' && (
                <>
                  <span className="w-2 h-2 rounded-full bg-rose-500" />
                  <span className="text-rose-700 bg-rose-50/50">RECONNECTING...</span>
                </>
              )}
            </div>
          </div>

          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#111817]">
            LMS Platform &amp; Commerce Operations
          </h1>
          <div className="flex items-center gap-2 mt-1 text-xs text-[#586765]">
            <span>Real-time verified metrics from PostgreSQL database operations.</span>
            <span>&bull;</span>
            <span className="font-mono text-[11px] text-[#8A9795]" suppressHydrationWarning>
              Last updated: {mounted && lastUpdated ? lastUpdated.toLocaleTimeString('en-IN') : 'Just now'}
            </span>
          </div>
        </div>

        {/* Action Controls & Manual Refresh */}
        <div className="flex items-center gap-2.5">
          <button
            onClick={() => fetchLatestStats(true)}
            disabled={isFetching}
            title="Force immediate PostgreSQL refresh"
            className="flex items-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-bold bg-white border border-[#E3ECEA] text-[#176B68] hover:bg-[#F8FAFA] transition-colors shadow-2xs disabled:opacity-60 cursor-pointer"
          >
            <svg
              className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin text-[#176B68]' : ''}`}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
            >
              <path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67" />
            </svg>
            <span>{isFetching ? 'Updating...' : 'Refresh Now'}</span>
          </button>

          <Link
            href="/admin/courses"
            className="py-2.5 px-4 rounded-xl text-xs font-bold bg-[#176B68] text-white hover:bg-[#104E4D] transition-colors shadow-xs"
          >
            Manage Courses &amp; Builder
          </Link>
          <Link
            href="/admin/students"
            className="py-2.5 px-4 rounded-xl text-xs font-bold bg-white border border-[#E3ECEA] text-[#586765] hover:bg-neutral-50 transition-colors"
          >
            Manual Enrollment
          </Link>
        </div>
      </div>

      {/* 6 Core Operational Metric KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        {/* 1. Total Students */}
        <div className="p-5 rounded-2xl bg-white border border-[#E3ECEA] shadow-2xs transition-all hover:border-[#176B68]/30">
          <span className="text-[10.5px] font-mono uppercase font-bold text-[#586765] block mb-1">
            Total Students
          </span>
          <span className="text-2xl font-bold text-[#111817] block font-mono">
            {stats.totalStudents}
          </span>
          <span className="text-[10px] text-[#8A9795] mt-1 block">Registered profiles</span>
        </div>

        {/* 2. Active Catalog */}
        <div className="p-5 rounded-2xl bg-white border border-[#E3ECEA] shadow-2xs transition-all hover:border-[#176B68]/30">
          <span className="text-[10.5px] font-mono uppercase font-bold text-[#176B68] block mb-1">
            Active Catalog
          </span>
          <span className="text-2xl font-bold text-[#176B68] block font-mono">
            {stats.totalPublishedCourses}
          </span>
          <span className="text-[10px] text-[#8A9795] mt-1 block">Published specializations</span>
        </div>

        {/* 3. Draft Courses */}
        <div className="p-5 rounded-2xl bg-white border border-[#E3ECEA] shadow-2xs transition-all hover:border-amber-300">
          <span className="text-[10.5px] font-mono uppercase font-bold text-amber-600 block mb-1">
            Draft Courses
          </span>
          <span className="text-2xl font-bold text-amber-600 block font-mono">
            {stats.totalDraftCourses}
          </span>
          <span className="text-[10px] text-[#8A9795] mt-1 block">Unpublished in review</span>
        </div>

        {/* 4. Enrollments */}
        <div className="p-5 rounded-2xl bg-white border border-[#E3ECEA] shadow-2xs transition-all hover:border-emerald-300">
          <span className="text-[10.5px] font-mono uppercase font-bold text-emerald-600 block mb-1">
            Enrollments
          </span>
          <span className="text-2xl font-bold text-emerald-600 block font-mono">
            {stats.totalEnrollments}
          </span>
          <span className="text-[10px] text-[#8A9795] mt-1 block">Active course seats</span>
        </div>

        {/* 5. Total Orders */}
        <div className="p-5 rounded-2xl bg-white border border-[#E3ECEA] shadow-2xs transition-all hover:border-purple-300">
          <span className="text-[10.5px] font-mono uppercase font-bold text-purple-600 block mb-1">
            Total Orders
          </span>
          <span className="text-2xl font-bold text-purple-600 block font-mono">
            {stats.totalOrders}
          </span>
          <span className="text-[10px] text-[#8A9795] mt-1 block">
            {stats.completedOrdersCount} captured / {stats.pendingOrdersCount} pending
          </span>
        </div>

        {/* 6. Gross Revenue */}
        <div className="p-5 rounded-2xl bg-white border border-[#E3ECEA] shadow-2xs transition-all hover:border-[#16B6B8]">
          <span className="text-[10.5px] font-mono uppercase font-bold text-[#16B6B8] block mb-1">
            Gross Revenue
          </span>
          <span className="text-xl font-bold text-[#111817] block font-mono">
            ₹{stats.totalRevenue.toLocaleString('en-IN')}
          </span>
          <span className="text-[10px] text-emerald-600 font-bold mt-1 block">
            Verified Payments
          </span>
        </div>
      </div>

      {/* 2-Column Split: Recent Orders Table & Active Enrollments */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Column (7 cols): Recent Course Orders */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-[#E3ECEA] p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-[#E3ECEA]">
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-[#111817]">Recent Course Orders</h2>
              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-[#EBF7F5] text-[#176B68]">
                LIVE
              </span>
            </div>
            <Link href="/admin/orders" className="text-xs font-bold text-[#176B68] hover:underline">
              View All Orders &rarr;
            </Link>
          </div>

          {stats.recentOrders.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#8A9795]">
              <p>No orders recorded yet.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#F8FAFA] text-[#586765] font-mono uppercase text-[10px]">
                  <tr>
                    <th className="py-2.5 px-3 rounded-l-lg">Order Ref</th>
                    <th className="py-2.5 px-3">Student</th>
                    <th className="py-2.5 px-3">Amount</th>
                    <th className="py-2.5 px-3">Created</th>
                    <th className="py-2.5 px-3 rounded-r-lg">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E3ECEA]/60">
                  {stats.recentOrders.map((ord) => (
                    <tr key={ord.id} className="hover:bg-[#F8FAFA] transition-colors">
                      <td className="py-3 px-3 font-mono font-bold text-[#176B68]">
                        {ord.orderNumber}
                      </td>
                      <td className="py-3 px-3">
                        <span className="font-bold text-[#111817] block leading-tight">
                          {ord.studentName}
                        </span>
                        <span className="text-[10px] text-[#8A9795] block font-mono">
                          {ord.studentEmail}
                        </span>
                      </td>
                      <td className="py-3 px-3 font-bold text-[#111817] font-mono">
                        ₹{ord.totalAmount.toLocaleString('en-IN')}
                      </td>
                      <td className="py-3 px-3 text-[11px] text-[#8A9795] font-mono whitespace-nowrap" suppressHydrationWarning>
                        {new Date(ord.createdAt).toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                        })}{' '}
                        {new Date(ord.createdAt).toLocaleTimeString('en-IN', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold font-mono uppercase ${
                            ord.status === 'completed'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : ord.status === 'pending'
                              ? 'bg-amber-50 text-amber-700 border border-amber-200'
                              : 'bg-rose-50 text-rose-700 border border-rose-200'
                          }`}
                        >
                          {ord.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Right Column (5 cols): Active Enrollments */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-[#E3ECEA] p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-[#E3ECEA]">
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-[#111817]">Active Enrollments</h2>
              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-[#EBF7F5] text-[#176B68]">
                LIVE
              </span>
            </div>
            <Link href="/admin/students" className="text-xs font-bold text-[#176B68] hover:underline">
              Manage Access &rarr;
            </Link>
          </div>

          {stats.recentEnrollments.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#8A9795]">
              <p>No active enrollments recorded.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {stats.recentEnrollments.map((enr) => {
                const student = users.find((u) => u.id === enr.studentId);
                const course = courses.find((c) => c.id === enr.courseId);
                const studentName = enr.studentName || student?.name || 'Student';
                const courseTitle = enr.courseTitle || course?.title || 'Course';

                return (
                  <div
                    key={enr.id}
                    className="p-3 rounded-xl bg-[#F8FAFA] border border-[#E3ECEA] flex items-center justify-between gap-3 text-xs hover:border-[#176B68]/30 transition-colors"
                  >
                    <div className="min-w-0">
                      <span className="font-bold text-[#111817] block truncate">
                        {studentName}
                      </span>
                      <span className="text-[11px] text-[#176B68] font-medium block truncate">
                        {courseTitle}
                      </span>
                      <span className="text-[10px] text-[#8A9795] block mt-0.5 font-mono" suppressHydrationWarning>
                        Enrolled:{' '}
                        {new Date(enr.enrolledAt).toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </span>
                    </div>

                    <div className="text-right shrink-0">
                      <span
                        className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded font-bold block mb-1 ${
                          enr.status === 'active'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-neutral-100 text-neutral-600 border border-neutral-200'
                        }`}
                      >
                        {enr.status}
                      </span>
                      <span className="text-[9px] font-mono uppercase text-[#8A9795] block">
                        {enr.source}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {initialLifecycleOverview && (
        <AdminAcquisitionSection initialOverview={initialLifecycleOverview} />
      )}

      {/* System Audit Trail Log */}
      <div className="bg-white rounded-2xl border border-[#E3ECEA] p-6 shadow-xs space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-[#E3ECEA]">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-[#111817]">
              Recent System Audit Logs (Role-Based Action Integrity)
            </h2>
            <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-[#EBF7F5] text-[#176B68]">
              LIVE
            </span>
          </div>
          <span className="text-[11px] text-[#8A9795] font-mono">Auto-refreshed</span>
        </div>

        {stats.recentAuditLogs.length === 0 ? (
          <div className="py-8 text-center text-xs text-[#8A9795]">
            <p>No audit events recorded.</p>
          </div>
        ) : (
          <div className="divide-y divide-[#E3ECEA]/60 text-xs">
            {stats.recentAuditLogs.map((log) => (
              <div
                key={log.id}
                className="py-2.5 flex items-center justify-between gap-4 hover:bg-[#F8FAFA] px-2 rounded-lg transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="font-mono text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[#EBF7F5] text-[#176B68] shrink-0">
                    {log.action}
                  </span>
                  <span className="text-[#111817] font-medium truncate">
                    {log.entityType} ({log.entityId})
                  </span>
                </div>
                <div className="flex items-center gap-3 text-[11px] text-[#8A9795] font-mono shrink-0">
                  <span className="text-[#586765]">{log.userEmail}</span>
                  <span suppressHydrationWarning>&bull;</span>
                  <span suppressHydrationWarning>
                    {new Date(log.createdAt).toLocaleDateString('en-IN', {
                      day: 'numeric',
                      month: 'short',
                    })}{' '}
                    {new Date(log.createdAt).toLocaleTimeString('en-IN')}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
