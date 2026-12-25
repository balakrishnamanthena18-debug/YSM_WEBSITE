'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  markAdminNotificationReadAction,
  markAllAdminNotificationsReadAction,
} from '@/app/actions/admin-notifications';
import type {
  AdminNotificationEventType,
  AdminNotificationItem,
} from '@/lib/notifications/admin-notifications';

interface AdminNotificationsClientProps {
  initialItems: AdminNotificationItem[];
  unreadCount: number;
  migrationPending: boolean;
}

const EVENT_LABELS: Record<AdminNotificationEventType, { label: string; badge: string }> = {
  NEW_REGISTRATION: {
    label: 'New Registration',
    badge: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  PAYMENT_FAILED: {
    label: 'Payment Failed',
    badge: 'bg-red-50 text-red-700 border-red-200',
  },
  PAYMENT_VERIFICATION_PENDING: {
    label: 'Verification Pending',
    badge: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  PAYMENT_CAPTURED: {
    label: 'Payment Captured',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  PAYMENT_SUPPORT_REQUEST: {
    label: 'Support Request',
    badge: 'bg-purple-50 text-purple-700 border-purple-200',
  },
  REFUND_COMPLETED: {
    label: 'Refund Completed',
    badge: 'bg-slate-100 text-slate-700 border-slate-200',
  },
};

export function AdminNotificationsClient({
  initialItems,
  unreadCount,
  migrationPending,
}: AdminNotificationsClientProps) {
  const router = useRouter();
  const [filterType, setFilterType] = useState<'ALL' | AdminNotificationEventType>('ALL');
  const [busyId, setBusyId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    if (filterType === 'ALL') return initialItems;
    return initialItems.filter((it) => it.eventType === filterType);
  }, [initialItems, filterType]);

  const handleMarkRead = async (id: string) => {
    setBusyId(id);
    try {
      await markAdminNotificationReadAction(id);
      router.refresh();
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkAllRead = async () => {
    setBusyId('all');
    try {
      await markAllAdminNotificationsReadAction();
      router.refresh();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      {migrationPending && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          Showing live synthesized registration, payment, and support events. Apply{' '}
          <code className="font-mono font-semibold">
            supabase/migrations/20261224000005_admin_lifecycle_notifications.sql
          </code>{' '}
          after owner approval to enable persistent read/unread state.
        </div>
      )}

      <div className="bg-white rounded-2xl border border-[#E3ECEA] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="text-sm font-bold text-[#111817]">
            Lifecycle Notification Center
          </span>
          <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#102B46] text-white">
            {unreadCount} Unread
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={filterType}
            onChange={(e) =>
              setFilterType(e.target.value as 'ALL' | AdminNotificationEventType)
            }
            className="px-3 py-1.5 rounded-lg border border-[#E3ECEA] text-xs bg-white text-[#111817]"
          >
            <option value="ALL">All Events</option>
            <option value="NEW_REGISTRATION">New Registrations</option>
            <option value="PAYMENT_FAILED">Payment Failures</option>
            <option value="PAYMENT_VERIFICATION_PENDING">Verification Pending</option>
            <option value="PAYMENT_CAPTURED">Payment Captured</option>
            <option value="PAYMENT_SUPPORT_REQUEST">Support Requests</option>
          </select>

          {!migrationPending && unreadCount > 0 && (
            <button
              type="button"
              disabled={busyId === 'all'}
              onClick={handleMarkAllRead}
              className="px-3 py-1.5 rounded-lg border border-[#E3ECEA] text-xs font-semibold text-[#176B68] hover:bg-[#F8FAFA] cursor-pointer"
            >
              Mark All Read
            </button>
          )}
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-[#E3ECEA] divide-y divide-[#F0F4F3] overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#586765]">
            No lifecycle notifications match the selected filter.
          </div>
        ) : (
          filtered.map((n) => {
            const meta = EVENT_LABELS[n.eventType];
            return (
              <div
                key={n.id}
                className={`p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  n.isRead ? 'bg-white' : 'bg-[#FAF8F4]/70'
                }`}
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${meta.badge}`}
                    >
                      {meta.label}
                    </span>
                    {!n.isRead && (
                      <span className="w-2 h-2 rounded-full bg-[#176B68]" title="Unread" />
                    )}
                    <span className="text-[11px] font-mono text-[#586765]">
                      {new Date(n.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <div className="text-sm font-bold text-[#111817]">{n.title}</div>
                  <div className="text-xs text-[#586765]">{n.message}</div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {n.linkUrl && (
                    <Link
                      href={n.linkUrl}
                      className="px-3 py-1.5 rounded-lg border border-[#E3ECEA] text-xs font-semibold text-[#102B46] hover:bg-[#F8FAFA]"
                    >
                      Inspect &rarr;
                    </Link>
                  )}
                  {!migrationPending && !n.isRead && (
                    <button
                      type="button"
                      disabled={busyId === n.id}
                      onClick={() => handleMarkRead(n.id)}
                      className="px-3 py-1.5 rounded-lg bg-[#176B68] text-white text-xs font-semibold hover:bg-[#104E4D] cursor-pointer"
                    >
                      Mark Read
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
