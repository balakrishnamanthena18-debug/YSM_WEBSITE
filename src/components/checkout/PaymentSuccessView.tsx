'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Container } from '@/components/ui/Container';
import type { AuthoritativePricingSummary } from '@/lib/payments/pricing-summary';

export interface ActivatedCourseItem {
  id: string;
  courseId: string;
  courseTitle: string;
  deliveryType: string | null;
  enrolled: boolean;
}

export interface PaymentSuccessViewProps {
  orderId: string;
  orderNumber: string;
  status: 'completed' | 'pending' | 'failed' | 'cancelled' | 'refunded';
  studentName: string;
  studentEmail: string;
  totalAmount: number;
  currency: string;
  paymentMethod: string;
  razorpayPaymentId: string | null;
  paymentDateTimeIst: string;
  courses: ActivatedCourseItem[];
  pricing: AuthoritativePricingSummary;
}

export function PaymentSuccessView({
  orderId,
  orderNumber,
  status,
  studentName,
  studentEmail,
  totalAmount,
  currency,
  paymentMethod,
  razorpayPaymentId,
  paymentDateTimeIst,
  courses,
  pricing,
}: PaymentSuccessViewProps) {
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const isPaid = status === 'completed';
  const isFailed = status === 'failed' || status === 'cancelled';
  const firstCourse = courses.find((c) => c.enrolled) || courses[0];

  const handleDownloadReceipt = async () => {
    if (!isPaid || downloading) return;
    setDownloading(true);
    setDownloadError(null);
    try {
      const res = await fetch(`/api/learning/orders/${encodeURIComponent(orderId)}/receipt`, {
        method: 'GET',
        cache: 'no-store',
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(
          typeof errBody?.error === 'string'
            ? errBody.error
            : 'Unable to download receipt right now. Please try again.'
        );
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const safeRef = orderNumber.replace(/[^A-Za-z0-9-_]/g, '');
      a.download = `YSM-Infotech-Receipt-${safeRef}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'Download failed.');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="py-12 sm:py-16 lg:py-20 bg-[#F2F8FA] min-h-[80vh]">
      <style>{`
        @keyframes ysmRingExpand {
          0% { transform: scale(0.82); opacity: 0.7; }
          100% { transform: scale(1.48); opacity: 0; }
        }
        @keyframes ysmCheckDraw {
          to { stroke-dashoffset: 0; }
        }
        @keyframes ysmFadeUp {
          0% { opacity: 0; transform: translateY(10px); }
          100% { opacity: 1; transform: translateY(0); }
        }
        .ysm-success-ring { animation: ysmRingExpand 1.15s cubic-bezier(0.16, 1, 0.3, 1) forwards; }
        .ysm-check-path {
          stroke-dasharray: 42;
          stroke-dashoffset: 42;
          animation: ysmCheckDraw 0.65s cubic-bezier(0.16, 1, 0.3, 1) 0.18s forwards;
        }
        .ysm-fade-up { animation: ysmFadeUp 0.55s cubic-bezier(0.16, 1, 0.3, 1) both; }
        @media (prefers-reduced-motion: reduce) {
          .ysm-success-ring { animation: none; opacity: 0; }
          .ysm-check-path { animation: none; stroke-dashoffset: 0; }
          .ysm-fade-up { animation: none; opacity: 1; transform: none; }
        }
      `}</style>

      <Container>
        <div className="max-w-3xl mx-auto space-y-8">
          {/* SECTION A — Animated Confirmation Header */}
          <div className="text-center ysm-fade-up">
            <div className="relative w-20 h-20 mx-auto mb-6 flex items-center justify-center">
              {isPaid && (
                <span
                  aria-hidden="true"
                  className="ysm-success-ring absolute inset-0 rounded-full border-2 border-[#0EA5B7]"
                />
              )}
              <div
                className={`relative z-10 w-20 h-20 rounded-full border-2 flex items-center justify-center shadow-sm ${
                  isPaid
                    ? 'bg-[#E6F4F8] border-[#0EA5B7] text-[#094860]'
                    : isFailed
                    ? 'bg-rose-50 border-rose-300 text-rose-600'
                    : 'bg-amber-50 border-amber-300 text-amber-600'
                }`}
              >
                {isPaid ? (
                  <svg
                    className="w-10 h-10"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <polyline className="ysm-check-path" points="4.5 12.5 9.5 17.5 19.5 7.5" />
                  </svg>
                ) : isFailed ? (
                  <svg className="w-9 h-9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                ) : (
                  <svg className="w-9 h-9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                    <circle cx="12" cy="12" r="9.5" />
                    <polyline points="12 7 12 12 15.5 14" />
                  </svg>
                )}
              </div>
            </div>

            <div className="mb-3">
              <span
                role="status"
                className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-[0.14em] border ${
                  isPaid
                    ? 'bg-[#E6F4F8] border-[#0EA5B7]/35 text-[#094860]'
                    : isFailed
                    ? 'bg-rose-50 border-rose-200 text-rose-700'
                    : 'bg-amber-50 border-amber-200 text-amber-800'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    isPaid ? 'bg-[#0EA5B7]' : isFailed ? 'bg-rose-500' : 'bg-amber-500'
                  }`}
                  aria-hidden="true"
                />
                {isPaid
                  ? 'Paid • Verified'
                  : isFailed
                  ? `Payment ${status === 'cancelled' ? 'Cancelled' : 'Failed'}`
                  : 'Verification Pending'}
              </span>
            </div>

            <p className="font-mono text-[11px] font-bold uppercase tracking-[0.18em] text-[#094860] mb-1.5">
              {isPaid ? 'PAYMENT SUCCESSFUL' : isFailed ? 'PAYMENT NOT COMPLETED' : 'ORDER RECORDED'}
            </p>
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-[#082F3A]">
              {isPaid
                ? 'Welcome to YSM Infotech!'
                : isFailed
                ? 'Your Order Was Saved'
                : 'Awaiting Payment Confirmation'}
            </h1>
            <p className="text-sm sm:text-[15px] text-[#4C6670] max-w-xl mx-auto mt-2.5 leading-relaxed">
              {isPaid
                ? 'Your payment has been verified and your enrollment is now active.'
                : isFailed
                ? 'No verified payment was captured for this order. You can retry payment anytime from My Orders & Payments.'
                : 'Your order is recorded and awaiting final confirmation from Razorpay. Course access activates automatically once verified.'}
            </p>
          </div>

          {/* SECTION B — Payment Confirmation Card */}
          <section
            aria-labelledby="payment-confirmation-heading"
            className="ysm-fade-up bg-white rounded-2xl border border-[#D7E7ED] shadow-[0_8px_30px_rgba(8,47,58,0.05)] overflow-hidden"
          >
            <div className="h-1 bg-gradient-to-r from-[#082F3A] via-[#094860] to-[#0EA5B7]" aria-hidden="true" />
            <div className="p-6 sm:p-8 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#D7E7ED]">
                <div>
                  <h2 id="payment-confirmation-heading" className="text-xs font-mono font-bold uppercase tracking-wider text-[#094860]">
                    Payment Confirmation
                  </h2>
                  <p className="text-base font-bold text-[#082F3A] mt-0.5 font-mono">
                    {orderNumber}
                  </p>
                </div>
                <div className="text-right">
                  <span className="text-[11px] font-medium text-[#556D76] block">Total Amount Paid</span>
                  <span className="text-xl sm:text-2xl font-bold text-[#094860] tabular-nums">
                    {currency.toUpperCase() === 'INR' ? '₹' : `${currency} `}
                    {totalAmount.toLocaleString('en-IN')}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs sm:text-[13px]">
                <div className="p-3.5 rounded-xl bg-[#F2F8FA] border border-[#D7E7ED]">
                  <span className="text-[#556D76] block mb-0.5">Student Full Name</span>
                  <span className="font-semibold text-[#082F3A]">{studentName || 'Student'}</span>
                </div>
                <div className="p-3.5 rounded-xl bg-[#F2F8FA] border border-[#D7E7ED]">
                  <span className="text-[#556D76] block mb-0.5">Registered Email</span>
                  <span className="font-semibold text-[#082F3A] break-all">
                    {studentEmail || 'Verified Account Email'}
                  </span>
                </div>
                <div className="p-3.5 rounded-xl bg-[#F2F8FA] border border-[#D7E7ED]">
                  <span className="text-[#556D76] block mb-0.5">Payment Date &amp; Time</span>
                  <span className="font-semibold text-[#082F3A]">{paymentDateTimeIst}</span>
                </div>
                <div className="p-3.5 rounded-xl bg-[#F2F8FA] border border-[#D7E7ED]">
                  <span className="text-[#556D76] block mb-0.5">Payment Method</span>
                  <span className="font-semibold text-[#082F3A]">{paymentMethod}</span>
                </div>
                {razorpayPaymentId && isPaid && (
                  <div className="p-3.5 rounded-xl bg-[#F2F8FA] border border-[#D7E7ED] sm:col-span-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[#556D76]">Razorpay Payment ID</span>
                    <span className="font-mono font-semibold text-[#082F3A]">{razorpayPaymentId}</span>
                  </div>
                )}
              </div>

              {/* Authoritative Historical Financial Breakdown */}
              <div className="rounded-xl border border-[#D7E7ED] bg-[#F8FCFD] overflow-hidden text-xs sm:text-[13px]">
                <div className="px-4 py-2.5 bg-[#E6F4F8] border-b border-[#D7E7ED] flex items-center justify-between gap-2">
                  <span className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-[#094860]">
                    Financial Breakdown
                  </span>
                  <span className="text-[11px] text-[#4C6670]">
                    {pricing.hasItemizedPricing
                      ? 'Historical checkout snapshot'
                      : 'Order total snapshot'}
                  </span>
                </div>
                <div className="divide-y divide-[#E3EEF2] px-4">
                  <div className="py-2.5 flex items-center justify-between gap-3">
                    <span className="text-[#4C6670]">Original Course Price (MRP)</span>
                    <span className="font-mono font-semibold text-[#082F3A] tabular-nums">
                      {pricing.originalMrpTotal !== null
                        ? `${pricing.currency === 'INR' ? '₹' : `${pricing.currency} `}${pricing.originalMrpTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                        : 'Not recorded'}
                    </span>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-3">
                    <span className="text-[#4C6670]">Course Discount</span>
                    <span className={`font-mono font-semibold tabular-nums ${(pricing.courseDiscountTotal ?? 0) > 0 ? 'text-[#094860]' : 'text-[#4C6670]'}`}>
                      {pricing.courseDiscountTotal !== null
                        ? `${pricing.courseDiscountTotal > 0 ? '- ' : ''}${pricing.currency === 'INR' ? '₹' : `${pricing.currency} `}${pricing.courseDiscountTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                        : 'Not recorded'}
                    </span>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-3">
                    <span className="text-[#4C6670]">Subtotal After Course Discount</span>
                    <span className="font-mono font-semibold text-[#082F3A] tabular-nums">
                      {pricing.currency === 'INR' ? '₹' : `${pricing.currency} `}
                      {pricing.subtotalAfterCourseDiscount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-3">
                    <span className="text-[#4C6670]">
                      Coupon Discount{pricing.couponCode ? ` (${pricing.couponCode})` : ''}
                    </span>
                    <span className={`font-mono font-semibold tabular-nums ${pricing.couponDiscount > 0 ? 'text-[#094860]' : 'text-[#4C6670]'}`}>
                      {pricing.couponDiscount > 0 ? '- ' : ''}
                      {pricing.currency === 'INR' ? '₹' : `${pricing.currency} `}
                      {pricing.couponDiscount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-3 bg-[#EBF6F9] -mx-4 px-4">
                    <span className="font-semibold text-[#082F3A]">Total Discount / Savings</span>
                    <span className="font-mono font-bold text-[#094860] tabular-nums">
                      {pricing.totalDiscount > 0 ? '- ' : ''}
                      {pricing.currency === 'INR' ? '₹' : `${pricing.currency} `}
                      {pricing.totalDiscount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-3">
                    <span className="text-[#4C6670]">Final Payable Amount</span>
                    <span className="font-mono font-semibold text-[#082F3A] tabular-nums">
                      {pricing.currency === 'INR' ? '₹' : `${pricing.currency} `}
                      {pricing.finalPayableAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div className="py-3 flex items-center justify-between gap-3 bg-[#082F3A] -mx-4 px-4 text-white">
                    <span className="font-semibold tracking-wide text-[11px] uppercase">
                      Actual Captured Payment
                    </span>
                    <span className="font-mono font-bold text-[#22D3EE] tabular-nums">
                      {pricing.currency === 'INR' ? '₹' : `${pricing.currency} `}
                      {(pricing.capturedPaymentAmount ?? pricing.finalPayableAmount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                </div>
              </div>

              {/* Receipt & Primary Actions */}
              <div className="pt-2 flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3 print:hidden">
                <Link
                  href="/learning"
                  className="inline-flex items-center justify-center gap-2 h-11 px-6 rounded-xl font-semibold text-sm bg-[#094860] hover:bg-[#073649] text-white transition-colors shadow-xs"
                >
                  <span>Go to Student Dashboard</span>
                  <span aria-hidden="true">&rarr;</span>
                </Link>

                {isPaid && firstCourse && (
                  <Link
                    href={`/learning/courses/${firstCourse.courseId}`}
                    className="inline-flex items-center justify-center gap-2 h-11 px-6 rounded-xl font-semibold text-sm bg-[#0EA5B7] hover:bg-[#094860] text-white transition-colors"
                  >
                    <span>Start Learning</span>
                  </Link>
                )}

                {isPaid && (
                  <button
                    type="button"
                    onClick={handleDownloadReceipt}
                    disabled={downloading}
                    className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-xl font-semibold text-sm border border-[#D7E7ED] bg-white hover:bg-[#F2F8FA] text-[#082F3A] transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    <svg className="w-4 h-4 text-[#094860]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                      <polyline points="7 10 12 15 17 10" />
                      <line x1="12" y1="15" x2="12" y2="3" />
                    </svg>
                    <span>{downloading ? 'Preparing PDF...' : 'Download Payment Receipt'}</span>
                  </button>
                )}

                {isPaid && (
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center justify-center h-11 px-4 rounded-xl font-semibold text-xs border border-[#D7E7ED] bg-white hover:bg-[#F2F8FA] text-[#4C6670] transition-colors cursor-pointer"
                  >
                    Print Receipt
                  </button>
                )}

                <Link
                  href="/learning/orders"
                  className="inline-flex items-center justify-center h-11 px-4 rounded-xl font-semibold text-xs text-[#094860] hover:underline"
                >
                  View My Orders
                </Link>
              </div>

              {downloadError && (
                <p role="alert" className="text-xs text-rose-700 font-medium">
                  {downloadError}
                </p>
              )}
            </div>
          </section>

          {/* SECTION C — Course Activation */}
          {courses.length > 0 && (
            <section aria-labelledby="activated-courses-heading" className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2
                  id="activated-courses-heading"
                  className="text-xs font-mono font-bold uppercase tracking-[0.14em] text-[#094860]"
                >
                  {isPaid ? 'Your Learning Journey Starts Here' : 'Courses in This Order'}
                </h2>
                <span className="text-xs text-[#556D76]">
                  {courses.length} {courses.length === 1 ? 'Program' : 'Programs'}
                </span>
              </div>

              <div className="space-y-3">
                {courses.map((course) => (
                  <div
                    key={course.id}
                    className="bg-white rounded-2xl border border-[#D7E7ED] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-2xs"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10.5px] font-bold uppercase tracking-wider border ${
                            course.enrolled
                              ? 'bg-[#E6F4F8] border-[#0EA5B7]/30 text-[#094860]'
                              : 'bg-amber-50 border-amber-200 text-amber-800'
                          }`}
                        >
                          {course.enrolled ? 'ENROLLED' : 'PENDING PAYMENT'}
                        </span>
                        {course.deliveryType && (
                          <span className="text-[11px] font-medium text-[#556D76]">
                            {course.deliveryType === 'LIVE_INSTRUCTOR_LED'
                              ? 'Live Training'
                              : 'E-Learning'}
                          </span>
                        )}
                      </div>
                      <h3 className="text-base font-bold text-[#082F3A]">{course.courseTitle}</h3>
                    </div>

                    {course.enrolled ? (
                      <Link
                        href={`/learning/courses/${course.courseId}`}
                        className="inline-flex items-center justify-center gap-1.5 h-10 px-5 rounded-xl text-xs font-semibold bg-[#094860] hover:bg-[#073649] text-white transition-colors shrink-0"
                      >
                        <span>Start Learning</span>
                        <span aria-hidden="true">&rarr;</span>
                      </Link>
                    ) : (
                      <Link
                        href="/learning/orders"
                        className="inline-flex items-center justify-center h-10 px-4 rounded-xl text-xs font-semibold border border-[#D7E7ED] text-[#082F3A] hover:bg-[#F2F8FA] transition-colors shrink-0"
                      >
                        Check Status
                      </Link>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* SECTION D — Student Onboarding Next Steps */}
          {isPaid && (
            <section aria-labelledby="onboarding-heading" className="space-y-4 print:hidden">
              <div>
                <h2
                  id="onboarding-heading"
                  className="text-xs font-mono font-bold uppercase tracking-[0.14em] text-[#094860]"
                >
                  Your Next Steps
                </h2>
                <p className="text-sm text-[#4C6670] mt-1">
                  Congratulations on taking the next step in your professional learning journey.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-white rounded-2xl border border-[#D7E7ED] p-5 flex flex-col justify-between gap-4">
                  <div>
                    <span className="font-mono text-[11px] font-bold text-[#0EA5B7]">STEP 01</span>
                    <h3 className="text-sm font-bold text-[#082F3A] mt-1">
                      Access Your Learning Portal
                    </h3>
                    <p className="text-xs text-[#4C6670] mt-1.5 leading-relaxed">
                      Your course enrollment is active. Open your dashboard to explore your courses.
                    </p>
                  </div>
                  <Link
                    href="/learning"
                    className="text-xs font-semibold text-[#094860] hover:underline"
                  >
                    Open Learning Portal &rarr;
                  </Link>
                </div>

                <div className="bg-white rounded-2xl border border-[#D7E7ED] p-5 flex flex-col justify-between gap-4">
                  <div>
                    <span className="font-mono text-[11px] font-bold text-[#0EA5B7]">STEP 02</span>
                    <h3 className="text-sm font-bold text-[#082F3A] mt-1">
                      Start Your First Lesson
                    </h3>
                    <p className="text-xs text-[#4C6670] mt-1.5 leading-relaxed">
                      Begin learning and explore your structured course curriculum right away.
                    </p>
                  </div>
                  <Link
                    href={firstCourse ? `/learning/courses/${firstCourse.courseId}` : '/learning/my-courses'}
                    className="text-xs font-semibold text-[#094860] hover:underline"
                  >
                    Start Learning &rarr;
                  </Link>
                </div>

                <div className="bg-white rounded-2xl border border-[#D7E7ED] p-5 flex flex-col justify-between gap-4">
                  <div>
                    <span className="font-mono text-[11px] font-bold text-[#0EA5B7]">STEP 03</span>
                    <h3 className="text-sm font-bold text-[#082F3A] mt-1">
                      Review Your Receipts &amp; Orders
                    </h3>
                    <p className="text-xs text-[#4C6670] mt-1.5 leading-relaxed">
                      Access your verified payment history and re-download your receipt anytime.
                    </p>
                  </div>
                  <Link
                    href="/learning/orders"
                    className="text-xs font-semibold text-[#094860] hover:underline"
                  >
                    Open My Orders &rarr;
                  </Link>
                </div>
              </div>
            </section>
          )}
        </div>
      </Container>
    </div>
  );
}
