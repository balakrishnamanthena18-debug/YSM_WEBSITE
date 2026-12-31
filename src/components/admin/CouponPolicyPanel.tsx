'use client';

import React, { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type {
  CouponPolicySummaryRow,
  CouponReservationHistoryRow,
} from '@/lib/admin/payment-reconciliation';
import { updateCouponPolicyAction } from '@/app/actions/payment-reconciliation';
import { formatIstDateTime, NOT_RECORDED_LABEL } from '@/lib/payments/format-ist';

interface CouponPolicyPanelProps {
  migrationApplied: boolean;
  policies: CouponPolicySummaryRow[];
  history: CouponReservationHistoryRow[];
}

export function CouponPolicyPanel({
  migrationApplied,
  policies,
  history,
}: CouponPolicyPanelProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [editing, setEditing] = useState<CouponPolicySummaryRow | null>(null);
  const [maxUses, setMaxUses] = useState('');
  const [maxPerUser, setMaxPerUser] = useState('');
  const [unlimitedPerUser, setUnlimitedPerUser] = useState(true);
  const [ttlMins, setTtlMins] = useState('20');
  const [restoreFull, setRestoreFull] = useState(true);
  const [restorePartial, setRestorePartial] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const openEditor = (p: CouponPolicySummaryRow) => {
    setEditing(p);
    setMaxUses(p.maxUses !== null ? String(p.maxUses) : '');
    setMaxPerUser(p.maxUsesPerUser !== null ? String(p.maxUsesPerUser) : '');
    setUnlimitedPerUser(p.maxUsesPerUser === null);
    setTtlMins(String(p.reservationTtlMinutes || 20));
    setRestoreFull(p.restoreOnFullRefund);
    setRestorePartial(p.restoreOnPartialRefund);
    setFeedback(null);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setFeedback(null);

    const parsedGlobal = maxUses.trim() === '' ? null : Number.parseInt(maxUses, 10);
    const parsedPerUser =
      unlimitedPerUser || maxPerUser.trim() === '' ? null : Number.parseInt(maxPerUser, 10);
    const parsedTtl = Number.parseInt(ttlMins, 10);

    startTransition(async () => {
      const res = await updateCouponPolicyAction(editing.id, {
        maxUses: parsedGlobal,
        maxUsesPerUser: parsedPerUser,
        reservationTtlMinutes: parsedTtl,
        restoreOnFullRefund: restoreFull,
        restoreOnPartialRefund: restorePartial,
      });
      setFeedback({ type: res.success ? 'ok' : 'err', text: res.message });
      if (res.success) {
        setEditing(null);
        router.refresh();
      }
    });
  };

  return (
    <section className="space-y-4 pt-6 border-t border-[#D7E7ED]">
      <div>
        <div className="flex items-center gap-2 mb-1">
          <span className="w-2 h-2 rounded-full bg-[#0EA5B7]" />
          <span className="font-mono text-[10.5px] font-bold text-[#094860] uppercase tracking-wider">
            Reservation &amp; Capacity Controls
          </span>
        </div>
        <h2 className="text-lg sm:text-xl font-extrabold text-[#082F3A]">
          Coupon Reservation Policy &amp; Live Capacity
        </h2>
        <p className="text-xs text-[#4C6670] mt-0.5">
          Configure per-student redemption limits, reservation TTL (5–60 min), and refund restoration policies.
        </p>
      </div>

      {!migrationApplied && (
        <div className="rounded-xl border border-[#D7E7ED] bg-[#F2F8FA] px-4 py-3.5 text-xs text-[#082F3A] flex flex-col sm:flex-row sm:items-center gap-2">
          <span className="inline-flex w-fit shrink-0 items-center px-2.5 py-0.5 rounded-full text-[10.5px] font-mono font-bold uppercase tracking-wider bg-[#E6F4F8] text-[#094860] border border-[#B8D8E3]">
            Planned for Next Phase
          </span>
          <span className="text-[#4C6670] leading-relaxed">
            Advanced coupon reservation holds, per-student redemption limits, and live capacity controls are planned for an upcoming development phase. All existing active coupons, pricing, and discount rules continue to work normally.
          </span>
        </div>
      )}

      {feedback && (
        <div
          role="status"
          className={`rounded-xl px-4 py-2.5 text-xs font-medium border ${
            feedback.type === 'ok'
              ? 'bg-[#E6F4F8] border-[#0EA5B7]/35 text-[#094860]'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {migrationApplied && (
        <>
          <div className="overflow-x-auto bg-white rounded-2xl border border-[#D7E7ED] shadow-2xs">
            <table className="w-full text-xs text-left min-w-[820px]">
              <thead className="bg-[#F2F8FA] text-[#4C6670] font-mono uppercase text-[10px] border-b border-[#D7E7ED]">
                <tr>
                  <th className="py-3 px-4">Coupon</th>
                  <th className="py-3 px-4">Consumed / Cap</th>
                  <th className="py-3 px-4">Active Holds</th>
                  <th className="py-3 px-4">Available</th>
                  <th className="py-3 px-4">Per-Student</th>
                  <th className="py-3 px-4">TTL</th>
                  <th className="py-3 px-4">Refund Restore</th>
                  <th className="py-3 px-4">Exp / Rel / Rest</th>
                  <th className="py-3 px-4 text-right">Policy</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3EEF2]">
                {policies.map((p) => (
                  <tr key={p.id} className="hover:bg-[#F8FCFD]">
                    <td className="py-3 px-4 font-mono font-bold text-[#082F3A]">{p.code}</td>
                    <td className="py-3 px-4 font-mono">
                      {p.usageCount} / {p.maxUses ?? '∞'}
                    </td>
                    <td className="py-3 px-4 font-mono text-[#0EA5B7] font-semibold">
                      {p.activeReservations}
                    </td>
                    <td className="py-3 px-4 font-mono font-bold text-[#094860]">
                      {p.availableCapacity ?? '∞'}
                    </td>
                    <td className="py-3 px-4 font-mono">
                      {p.maxUsesPerUser ?? 'Unlimited'}
                    </td>
                    <td className="py-3 px-4 font-mono">{p.reservationTtlMinutes}m</td>
                    <td className="py-3 px-4 text-[11px]">
                      Full: <strong>{p.restoreOnFullRefund ? 'Yes' : 'No'}</strong> &bull; Partial:{' '}
                      <strong>{p.restoreOnPartialRefund ? 'Yes' : 'No'}</strong>
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-[#556D76]">
                      {p.expiredReservations} / {p.releasedReservations} / {p.restoredRedemptions}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => openEditor(p)}
                        className="px-3 py-1.5 rounded-lg border border-[#D7E7ED] bg-white hover:border-[#094860] text-[#094860] font-semibold text-[11px] cursor-pointer"
                      >
                        Configure
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {history.length > 0 && (
            <div className="space-y-2">
              <h3 className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#094860]">
                Recent Coupon Reservation History
              </h3>
              <div className="overflow-x-auto bg-white rounded-2xl border border-[#D7E7ED]">
                <table className="w-full text-xs text-left min-w-[740px]">
                  <thead className="bg-[#F2F8FA] text-[#4C6670] font-mono uppercase text-[10px] border-b border-[#D7E7ED]">
                    <tr>
                      <th className="py-2.5 px-4">Order</th>
                      <th className="py-2.5 px-4">Student</th>
                      <th className="py-2.5 px-4">Coupon</th>
                      <th className="py-2.5 px-4">Discount</th>
                      <th className="py-2.5 px-4">Status</th>
                      <th className="py-2.5 px-4">Reserved At (IST)</th>
                      <th className="py-2.5 px-4">Consumed At (IST)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E3EEF2]">
                    {history.map((h) => (
                      <tr key={h.id}>
                        <td className="py-2.5 px-4 font-mono font-semibold text-[#082F3A]">{h.orderNumber}</td>
                        <td className="py-2.5 px-4">{h.studentName}</td>
                        <td className="py-2.5 px-4 font-mono text-[#094860]">{h.couponCode}</td>
                        <td className="py-2.5 px-4 font-mono">₹{h.discountAmount.toLocaleString('en-IN')}</td>
                        <td className="py-2.5 px-4 font-mono uppercase text-[10.5px]">{h.status}</td>
                        <td className="py-2.5 px-4 font-mono text-[11px] text-[#4C6670]">{formatIstDateTime(h.createdAt)}</td>
                        <td className="py-2.5 px-4 font-mono text-[11px] text-[#4C6670]">{h.consumedAt ? formatIstDateTime(h.consumedAt) : NOT_RECORDED_LABEL}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {editing && (
        <div
          className="fixed inset-0 z-50 bg-[#082F3A]/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSave}
            className="bg-white rounded-2xl border border-[#D7E7ED] max-w-md w-full p-6 space-y-4 text-xs"
          >
            <h3 className="text-base font-bold text-[#082F3A]">
              Configure Policy: <span className="font-mono text-[#094860]">{editing.code}</span>
            </h3>

            <label className="block font-semibold text-[#082F3A]">
              Global Usage Limit (blank = unlimited)
              <input
                type="number"
                min={1}
                value={maxUses}
                onChange={(e) => setMaxUses(e.target.value)}
                className="mt-1 w-full h-9 px-3 rounded-lg border border-[#D7E7ED] font-mono font-normal"
              />
            </label>

            <div className="space-y-1.5">
              <label className="inline-flex items-center gap-2 font-semibold text-[#082F3A]">
                <input
                  type="checkbox"
                  checked={unlimitedPerUser}
                  onChange={(e) => setUnlimitedPerUser(e.target.checked)}
                />
                Unlimited per-student redemption
              </label>
              {!unlimitedPerUser && (
                <input
                  type="number"
                  min={1}
                  required
                  value={maxPerUser}
                  onChange={(e) => setMaxPerUser(e.target.value)}
                  placeholder="Max uses per student"
                  className="w-full h-9 px-3 rounded-lg border border-[#D7E7ED] font-mono"
                />
              )}
            </div>

            <label className="block font-semibold text-[#082F3A]">
              Reservation TTL (5–60 minutes)
              <input
                type="number"
                min={5}
                max={60}
                required
                value={ttlMins}
                onChange={(e) => setTtlMins(e.target.value)}
                className="mt-1 w-full h-9 px-3 rounded-lg border border-[#D7E7ED] font-mono font-normal"
              />
            </label>

            <div className="space-y-2 pt-1">
              <label className="flex items-center gap-2 text-[#082F3A]">
                <input
                  type="checkbox"
                  checked={restoreFull}
                  onChange={(e) => setRestoreFull(e.target.checked)}
                />
                Restore coupon usage after confirmed full refund
              </label>
              <label className="flex items-center gap-2 text-[#082F3A]">
                <input
                  type="checkbox"
                  checked={restorePartial}
                  onChange={(e) => setRestorePartial(e.target.checked)}
                />
                Restore coupon usage after partial refund
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-4 py-2 rounded-lg border border-[#D7E7ED] font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isPending}
                className="px-4 py-2 rounded-lg bg-[#094860] hover:bg-[#073649] text-white font-semibold cursor-pointer disabled:opacity-60"
              >
                {isPending ? 'Saving...' : 'Save Policy'}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
