'use client';

import React, { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { resolvePaymentSupportRequestAction } from '@/app/actions/payment-support';

interface PaymentRow {
  id: string;
  orderId: string;
  orderNumber: string;
  studentName: string;
  studentEmail: string;
  razorpayPaymentId: string | null;
  razorpayOrderId: string | null;
  method: string | null;
  amount: number;
  status: string;
  capturedAt: string;
}

interface AttemptRow {
  id: string;
  orderNumber: string;
  studentEmail: string;
  attemptNumber: number;
  status: string;
  razorpayOrderId: string | null;
  razorpayPaymentId: string | null;
  errorDescription: string | null;
  createdAt: string;
}

interface SupportRow {
  id: string;
  referenceCode: string;
  orderNumber: string;
  studentEmail: string;
  category: string;
  description: string;
  transactionRef: string | null;
  status: string;
  adminResolutionNote: string | null;
  createdAt: string;
}

interface AuditRow {
  id: string;
  action: string;
  entityId: string;
  timestamp: string;
}

export function AdminPaymentsClient({
  payments,
  attempts,
  supportRequests,
  duplicateOrderNumbers,
  auditEvents,
  lifecycleMigrationPending,
}: {
  payments: PaymentRow[];
  attempts: AttemptRow[];
  supportRequests: SupportRow[];
  duplicateOrderNumbers: string[];
  auditEvents: AuditRow[];
  lifecycleMigrationPending: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<'ledger' | 'attempts' | 'pending' | 'support' | 'audit'>('ledger');
  const [noteById, setNoteById] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<string | null>(null);

  const q = search.trim().toLowerCase();
  const match = (s: string) => !q || s.toLowerCase().includes(q);

  const filteredPayments = payments.filter((p) =>
    match(`${p.orderNumber} ${p.studentName} ${p.studentEmail} ${p.razorpayPaymentId || ''}`)
  );
  const filteredAttempts = attempts.filter((a) =>
    match(`${a.orderNumber} ${a.studentEmail} ${a.razorpayPaymentId || ''} ${a.razorpayOrderId || ''}`)
  );
  const pendingVerification = filteredAttempts.filter(
    (a) => a.status === 'pending' || a.status === 'authorized'
  );
  const filteredSupport = supportRequests.filter((s) =>
    match(`${s.referenceCode} ${s.orderNumber} ${s.studentEmail} ${s.description}`)
  );

  const handleResolveSupport = (
    requestId: string,
    status: 'under_review' | 'resolved' | 'rejected'
  ) => {
    startTransition(async () => {
      setFeedback(null);
      const res = await resolvePaymentSupportRequestAction({
        requestId,
        status,
        resolutionNote: noteById[requestId],
      });
      if (res.success) {
        setFeedback(`Support request updated to ${status}.`);
        router.refresh();
      } else {
        setFeedback(res.error || 'Update failed.');
      }
    });
  };

  return (
    <div className="space-y-6 text-xs">
      {lifecycleMigrationPending && (
        <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-amber-900">
          <strong>Pending Migration Approval:</strong> Apply{' '}
          <code className="font-mono break-all">
            supabase/migrations/20261224000003_checkout_payment_lifecycle.sql
          </code>{' '}
          after owner approval to enable multi-attempt history and payment support request tracking.
        </div>
      )}

      {duplicateOrderNumbers.length > 0 && (
        <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-rose-900 font-semibold">
          Duplicate Capture Alert: Multiple captured payments detected for orders:{' '}
          {duplicateOrderNumbers.join(', ')}
        </div>
      )}

      {feedback && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-emerald-900 font-medium">
          {feedback}
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search order ref, student name, email, or Razorpay ID..."
          className="px-3.5 py-2 rounded-xl border border-[#E3ECEA] bg-white w-full sm:w-80"
        />

        <div className="flex flex-wrap gap-2">
          {(
            [
              ['ledger', `Payments (${filteredPayments.length})`],
              ['attempts', `Attempts (${filteredAttempts.length})`],
              ['pending', `Pending Verification (${pendingVerification.length})`],
              ['support', `Support (${filteredSupport.length})`],
              ['audit', `Audit (${auditEvents.length})`],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`px-3 py-1.5 rounded-lg font-semibold border cursor-pointer ${
                tab === k
                  ? 'bg-[#176B68] text-white border-[#176B68]'
                  : 'bg-white text-[#586765] border-[#E3ECEA]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'ledger' && (
        <div className="rounded-2xl bg-white border border-[#E3ECEA] overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E3ECEA] bg-[#F8FAFA] text-[11px] font-mono uppercase text-[#586765]">
                <th className="py-3 px-4">Order Ref</th>
                <th className="py-3 px-4">Student</th>
                <th className="py-3 px-4">Razorpay Payment ID</th>
                <th className="py-3 px-4">Method</th>
                <th className="py-3 px-4">Amount</th>
                <th className="py-3 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E3ECEA]">
              {filteredPayments.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-[#586765]">
                    No payment transactions match your search.
                  </td>
                </tr>
              ) : (
                filteredPayments.map((p) => (
                  <tr key={p.id} className="hover:bg-[#F8FAFA]">
                    <td className="py-3 px-4 font-mono font-bold text-[#176B68]">
                      {p.orderNumber}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#111817]">{p.studentName}</div>
                      <div className="text-[#586765]">{p.studentEmail}</div>
                    </td>
                    <td className="py-3 px-4 font-mono text-[#586765]">
                      {p.razorpayPaymentId || '—'}
                    </td>
                    <td className="py-3 px-4 uppercase text-[#586765]">{p.method || '—'}</td>
                    <td className="py-3 px-4 font-semibold text-[#111817]">
                      ₹{p.amount.toLocaleString('en-IN')}
                    </td>
                    <td className="py-3 px-4">
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        {p.status}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {(tab === 'attempts' || tab === 'pending') && (
        <div className="rounded-2xl bg-white border border-[#E3ECEA] overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E3ECEA] bg-[#F8FAFA] text-[11px] font-mono uppercase text-[#586765]">
                <th className="py-3 px-4">Order</th>
                <th className="py-3 px-4">Student</th>
                <th className="py-3 px-4">Attempt</th>
                <th className="py-3 px-4">Gateway IDs</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E3ECEA]">
              {(tab === 'pending' ? pendingVerification : filteredAttempts).length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-[#586765]">
                    No payment attempts found.
                  </td>
                </tr>
              ) : (
                (tab === 'pending' ? pendingVerification : filteredAttempts).map((a) => (
                  <tr key={a.id} className="hover:bg-[#F8FAFA]">
                    <td className="py-3 px-4 font-mono font-bold text-[#176B68]">
                      {a.orderNumber}
                    </td>
                    <td className="py-3 px-4">{a.studentEmail}</td>
                    <td className="py-3 px-4">#{a.attemptNumber}</td>
                    <td className="py-3 px-4 font-mono text-[11px]">
                      {a.razorpayPaymentId || a.razorpayOrderId || '—'}
                    </td>
                    <td className="py-3 px-4 uppercase font-semibold">{a.status}</td>
                    <td className="py-3 px-4 text-[#586765]">{a.errorDescription || '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'support' && (
        <div className="space-y-3">
          {filteredSupport.length === 0 ? (
            <div className="rounded-2xl bg-white border border-[#E3ECEA] p-8 text-center text-[#586765]">
              No payment support requests found.
            </div>
          ) : (
            filteredSupport.map((s) => (
              <div
                key={s.id}
                className="rounded-2xl bg-white border border-[#E3ECEA] p-5 space-y-3"
              >
                <div className="flex flex-wrap justify-between gap-2">
                  <div>
                    <span className="font-mono font-bold text-[#176B68]">{s.referenceCode}</span>{' '}
                    &bull; <span className="font-mono">{s.orderNumber}</span> &bull;{' '}
                    <span>{s.studentEmail}</span>
                  </div>
                  <span className="uppercase font-bold">{s.status.replace('_', ' ')}</span>
                </div>
                <p className="text-[#111817]">{s.description}</p>
                {s.transactionRef && (
                  <div className="font-mono text-[11px] text-[#586765]">
                    Gateway Ref: {s.transactionRef}
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E3ECEA]">
                  <input
                    type="text"
                    value={noteById[s.id] ?? s.adminResolutionNote ?? ''}
                    onChange={(e) => setNoteById({ ...noteById, [s.id]: e.target.value })}
                    placeholder="Admin resolution note..."
                    className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg border border-[#E3ECEA]"
                  />
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => handleResolveSupport(s.id, 'under_review')}
                    className="px-3 py-1.5 rounded-lg border border-[#E3ECEA] font-semibold cursor-pointer"
                  >
                    Under Review
                  </button>
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => handleResolveSupport(s.id, 'resolved')}
                    className="px-3 py-1.5 rounded-lg bg-[#176B68] text-white font-bold cursor-pointer"
                  >
                    Resolve
                  </button>
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => handleResolveSupport(s.id, 'rejected')}
                    className="px-3 py-1.5 rounded-lg border border-rose-200 text-rose-700 font-semibold cursor-pointer"
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'audit' && (
        <div className="rounded-2xl bg-white border border-[#E3ECEA] p-4 space-y-2">
          {auditEvents.length === 0 ? (
            <div className="text-center text-[#586765] py-4">No payment audit events recorded.</div>
          ) : (
            auditEvents.map((ev) => (
              <div
                key={ev.id}
                className="flex justify-between py-2 border-b border-[#E3ECEA] last:border-0"
              >
                <span className="font-mono font-semibold text-[#176B68]">{ev.action}</span>
                <span className="text-[#586765]">
                  {ev.entityId} &bull; {new Date(ev.timestamp).toLocaleString('en-IN')}
                </span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
