'use client';

import React, { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Container } from '@/components/ui/Container';
import {
  reconcileMyOrderAction,
  reportCheckoutOutcomeAction,
  retryOrderPaymentAction,
  verifyPaymentAction,
} from '@/app/actions/checkout';
import { submitPaymentSupportRequestAction } from '@/app/actions/payment-support';
import type { SupportCategory } from '@/lib/payments/lifecycle';

interface OrderItemView {
  id: string;
  orderNumber: string;
  courseTitle: string;
  baseAmount: number;
  discountAmount: number;
  couponCode: string | null;
  totalAmount: number;
  currency: string;
  status: string;
  razorpayOrderId: string | null;
  razorpayPaymentId: string | null;
  paymentStatus: string;
  createdAt: string;
  attempts: Array<{
    id: string;
    attemptNumber: number;
    status: string;
    razorpayOrderId: string | null;
    razorpayPaymentId: string | null;
    errorDescription: string | null;
    createdAt: string;
  }>;
}

interface SupportItemView {
  id: string;
  referenceCode: string;
  orderId: string;
  category: string;
  description: string;
  status: string;
  adminResolutionNote: string | null;
  createdAt: string;
}

export function StudentOrdersClient({
  studentName,
  studentEmail,
  orders,
  supportRequests,
  lifecycleMigrationPending,
}: {
  studentName: string;
  studentEmail: string;
  orders: OrderItemView[];
  supportRequests: SupportItemView[];
  lifecycleMigrationPending: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [filter, setFilter] = useState<'all' | 'pending' | 'completed' | 'failed' | 'refunded'>('all');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err' | 'warn'; text: string } | null>(null);
  const [downloadingOrderId, setDownloadingOrderId] = useState<string | null>(null);

  // Support modal state
  const [supportOrder, setSupportOrder] = useState<OrderItemView | null>(null);
  const [category, setCategory] = useState<SupportCategory>('amount_deducted_not_confirmed');
  const [attemptId, setAttemptId] = useState('');
  const [txRef, setTxRef] = useState('');
  const [description, setDescription] = useState('');

  const filtered = orders.filter((o) => {
    if (filter === 'all') return true;
    return o.status === filter;
  });

  const handleDownloadReceipt = async (o: OrderItemView) => {
    if (downloadingOrderId) return;
    setDownloadingOrderId(o.id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/learning/orders/${encodeURIComponent(o.id)}/receipt`, {
        method: 'GET',
        credentials: 'same-origin',
      });
      if (!res.ok) {
        let message = 'Unable to download receipt. Please try again.';
        try {
          const body = (await res.json()) as { error?: string };
          if (body?.error) message = body.error;
        } catch {
          // ignore non-JSON error body
        }
        setFeedback({ type: 'err', text: message });
        return;
      }

      const blob = await res.blob();
      const safeOrderRef = (o.orderNumber || o.id).replace(/[^a-zA-Z0-9_-]/g, '');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `YSM-Infotech-Receipt-${safeOrderRef || 'order'}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setFeedback({ type: 'err', text: 'Network error while downloading your PDF receipt.' });
    } finally {
      setDownloadingOrderId(null);
    }
  };

  const handleReconcile = (orderId: string) => {
    startTransition(async () => {
      setFeedback(null);
      const res = await reconcileMyOrderAction(orderId);
      setFeedback({
        type: res.status === 'completed' ? 'ok' : res.status === 'pending' ? 'warn' : 'err',
        text: res.message,
      });
      router.refresh();
    });
  };

  const handleRetryPayment = (o: OrderItemView) => {
    startTransition(async () => {
      setFeedback(null);
      const res = await retryOrderPaymentAction(o.id, `retry_${o.id}_${Date.now()}`);
      if (!res.success || !res.razorpayOrderId || !res.razorpayKeyId) {
        setFeedback({
          type: res.uncertainState ? 'warn' : 'err',
          text: res.error || 'Unable to initiate retry payment.',
        });
        return;
      }

      if (typeof window !== 'undefined' && window.Razorpay) {
        const rzp = new window.Razorpay({
          key: res.razorpayKeyId,
          amount: res.amountPaise,
          currency: 'INR',
          name: 'YSM Infotech LMS',
          description: `Retry Order ${o.orderNumber}`,
          order_id: res.razorpayOrderId,
          prefill: { name: studentName, email: studentEmail },
          theme: { color: '#094860' },
          handler: async (resp: {
            razorpay_payment_id: string;
            razorpay_order_id: string;
            razorpay_signature: string;
          }) => {
            const ver = await verifyPaymentAction({
              orderId: o.id,
              razorpayPaymentId: resp.razorpay_payment_id,
              razorpayOrderId: resp.razorpay_order_id,
              razorpaySignature: resp.razorpay_signature,
            });
            if (ver.success) {
              setFeedback({ type: 'ok', text: `Payment confirmed for ${o.orderNumber}. Courses activated!` });
              router.refresh();
            } else {
              setFeedback({
                type: ver.pendingVerification ? 'warn' : 'err',
                text: ver.error || 'Verification failed.',
              });
            }
          },
          modal: {
            ondismiss: async () => {
              await reportCheckoutOutcomeAction({
                orderId: o.id,
                razorpayOrderId: res.razorpayOrderId,
                outcome: 'cancelled',
              });
              router.refresh();
            },
          },
        });
        rzp.open();
      } else {
        setFeedback({
          type: 'ok',
          text: `Retry order ${res.razorpayOrderId} initialized. Refresh or open checkout when Razorpay script is loaded.`,
        });
        router.refresh();
      }
    });
  };

  const handleSubmitSupport = (e: React.FormEvent) => {
    e.preventDefault();
    if (!supportOrder) return;
    startTransition(async () => {
      setFeedback(null);
      const res = await submitPaymentSupportRequestAction({
        orderId: supportOrder.id,
        paymentAttemptId: attemptId || undefined,
        category,
        description,
        transactionRef: txRef || undefined,
      });
      if (res.success) {
        setFeedback({
          type: 'ok',
          text: `Support request submitted. Reference: ${res.referenceCode}`,
        });
        setSupportOrder(null);
        setDescription('');
        setTxRef('');
        router.refresh();
      } else {
        setFeedback({ type: 'err', text: res.error || 'Could not submit support request.' });
      }
    });
  };

  return (
    <div className="py-8 sm:py-10 bg-[#F2F8FA] min-h-[75vh]">
      <Container>
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#D7E7ED]">
            <div>
              <p className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#094860]">
                Billing &amp; Transaction History
              </p>
              <h1 className="text-2xl font-bold text-[#082734] mt-1">My Orders &amp; Payments</h1>
            </div>

            <div className="flex flex-wrap gap-2 text-xs">
              {(
                [
                  ['all', 'All'],
                  ['pending', 'Pending'],
                  ['completed', 'Successful'],
                  ['failed', 'Failed'],
                  ['refunded', 'Refunded'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`px-3.5 py-1.5 rounded-full font-semibold border cursor-pointer ${
                    filter === key
                      ? 'bg-[#094860] text-white border-[#094860]'
                      : 'bg-white text-[#4C6670] border-[#D7E7ED]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {lifecycleMigrationPending && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs text-amber-900">
              <strong>Pending Migration Approval:</strong> Apply{' '}
              <code className="font-mono break-all">
                supabase/migrations/20261224000003_checkout_payment_lifecycle.sql
              </code>{' '}
              after owner approval to enable multi-attempt history and persistent support requests.
            </div>
          )}

          {feedback && (
            <div
              className={`rounded-xl px-4 py-3 text-xs font-medium border ${
                feedback.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : feedback.type === 'warn'
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              {feedback.text}
            </div>
          )}

          {filtered.length === 0 ? (
            <div className="bg-white rounded-2xl border border-[#D7E7ED] p-8 text-center text-xs text-[#4C6670]">
              No orders found for this filter.
            </div>
          ) : (
            <div className="space-y-4">
              {filtered.map((o) => {
                const latestAttempt = o.attempts[0];
                const isUncertain =
                  latestAttempt?.status === 'pending' || latestAttempt?.status === 'authorized';
                const canRetry = o.status !== 'completed' && o.status !== 'refunded' && !isUncertain;

                return (
                  <div
                    key={o.id}
                    className="rounded-2xl bg-white border border-[#D7E7ED] p-5 sm:p-6 space-y-4 text-xs"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-[#094860]">
                            {o.orderNumber}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold uppercase border ${
                              o.status === 'completed'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : o.status === 'refunded'
                                ? 'bg-slate-100 text-slate-700 border-slate-200'
                                : o.status === 'failed'
                                ? 'bg-rose-50 text-rose-800 border-rose-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}
                          >
                            {o.status}
                          </span>
                        </div>
                        <h2 className="text-base font-bold text-[#082734] mt-1">
                          {o.courseTitle}
                        </h2>
                        <div className="text-[#4C6670] mt-0.5">
                          Placed {new Date(o.createdAt).toLocaleString('en-IN')} &bull; Total:{' '}
                          <strong className="text-[#082734]">
                            ₹{o.totalAmount.toLocaleString('en-IN')}
                          </strong>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {o.status === 'completed' && (
                          <>
                            <button
                              type="button"
                              disabled={downloadingOrderId === o.id}
                              onClick={() => handleDownloadReceipt(o)}
                              className="px-3.5 py-2 rounded-lg bg-[#094860] hover:bg-[#073649] text-white font-bold cursor-pointer disabled:opacity-60 transition-colors"
                            >
                              {downloadingOrderId === o.id ? 'Preparing PDF...' : 'Download Receipt'}
                            </button>
                            <Link
                              href={`/checkout/success?orderId=${encodeURIComponent(o.id)}`}
                              className="px-3.5 py-2 rounded-lg border border-[#D7E7ED] hover:border-[#094860] text-[#094860] font-semibold transition-colors"
                            >
                              View Details
                            </Link>
                          </>
                        )}
                        {o.status === 'pending' && (
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => handleReconcile(o.id)}
                            className="px-3.5 py-2 rounded-lg border border-[#D7E7ED] font-semibold cursor-pointer"
                          >
                            Check Status
                          </button>
                        )}
                        {canRetry && (
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => handleRetryPayment(o)}
                            className="px-3.5 py-2 rounded-lg bg-[#062C3C] text-white font-bold cursor-pointer"
                          >
                            Retry Payment
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setSupportOrder(o);
                            setAttemptId(latestAttempt?.id || '');
                          }}
                          className="px-3.5 py-2 rounded-lg border border-[#D7E7ED] font-semibold text-[#4C6670] cursor-pointer"
                        >
                          Report Payment Issue
                        </button>
                      </div>
                    </div>

                    {isUncertain && (
                      <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
                        Payment verification is in progress. Please do not make another payment until the transaction is checked.
                      </div>
                    )}

                    {o.attempts.length > 0 && (
                      <div className="pt-3 border-t border-[#D7E7ED] space-y-1.5">
                        <div className="font-semibold text-[#4C6670]">
                          Payment Attempts ({o.attempts.length})
                        </div>
                        {o.attempts.map((a) => (
                          <div
                            key={a.id}
                            className="flex flex-wrap justify-between gap-2 p-2 rounded-lg bg-[#F2F8FA] border border-[#D7E7ED]"
                          >
                            <span>
                              Attempt #{a.attemptNumber} &bull;{' '}
                              <strong className="uppercase">{a.status}</strong>
                              {a.errorDescription ? ` — ${a.errorDescription}` : ''}
                            </span>
                            <span className="font-mono text-[11px] text-[#4C6670]">
                              {a.razorpayPaymentId || a.razorpayOrderId || '—'}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Support Requests */}
          {supportRequests.length > 0 && (
            <div className="rounded-2xl bg-white border border-[#D7E7ED] p-6 space-y-3 text-xs">
              <h2 className="text-sm font-bold text-[#082734]">Payment Assistance Requests</h2>
              <div className="space-y-2">
                {supportRequests.map((s) => (
                  <div
                    key={s.id}
                    className="p-3 rounded-xl bg-[#F2F8FA] border border-[#D7E7ED] space-y-1"
                  >
                    <div className="flex justify-between font-semibold">
                      <span className="font-mono text-[#094860]">{s.referenceCode}</span>
                      <span className="uppercase">{s.status.replace('_', ' ')}</span>
                    </div>
                    <p className="text-[#082734]">{s.description}</p>
                    {s.adminResolutionNote && (
                      <p className="text-emerald-800 font-medium">
                        Resolution: {s.adminResolutionNote}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </Container>

      {/* Report Payment Issue Modal */}
      {supportOrder && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitSupport}
            className="bg-white rounded-2xl border border-[#D7E7ED] max-w-md w-full p-6 space-y-4 text-xs"
          >
            <h2 className="text-base font-bold text-[#082734]">
              Report Payment Issue ({supportOrder.orderNumber})
            </h2>
            <p className="text-[#4C6670]">
              Never include card numbers, CVV, passwords, or OTPs.
            </p>
            <div className="space-y-1">
              <label className="font-semibold text-[#4C6670]">Issue Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as SupportCategory)}
                className="w-full px-3 py-2 rounded-lg border border-[#D7E7ED]"
              >
                <option value="amount_deducted_not_confirmed">
                  Amount deducted but order not confirmed
                </option>
                <option value="payment_failed">Payment failed</option>
                <option value="duplicate_payment">Duplicate payment</option>
                <option value="receipt_missing">Receipt missing</option>
                <option value="refund_not_received">Refund not received</option>
                <option value="other">Other payment issue</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="font-semibold text-[#4C6670]">
                Optional Gateway / UPI Reference
              </label>
              <input
                type="text"
                value={txRef}
                onChange={(e) => setTxRef(e.target.value)}
                placeholder="e.g. pay_... or UTR reference"
                className="w-full px-3 py-2 rounded-lg border border-[#D7E7ED]"
              />
            </div>
            <div className="space-y-1">
              <label className="font-semibold text-[#4C6670]">Description</label>
              <textarea
                rows={3}
                required
                minLength={10}
                maxLength={2000}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe what happened..."
                className="w-full p-3 rounded-lg border border-[#D7E7ED]"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSupportOrder(null)}
                className="px-4 py-2 rounded-lg border border-[#D7E7ED] font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isPending}
                className="px-4 py-2 rounded-lg bg-[#094860] text-white font-bold cursor-pointer disabled:opacity-50"
              >
                Submit Request
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
