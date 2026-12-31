'use client';

import React, { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCart } from '@/context/CartContext';
import {
  processCheckoutAction,
  quoteCouponAction,
  reportCheckoutOutcomeAction,
  verifyPaymentAction,
} from '@/app/actions/checkout';
import { Container } from '@/components/ui/Container';

interface AuthenticatedUserProps {
  id: string;
  name: string;
  email: string;
  phone: string;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
      on: (event: string, cb: (resp: { error?: { code?: string; description?: string; metadata?: { payment_id?: string; order_id?: string } } }) => void) => void;
    };
  }
}

function loadRazorpayScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);
  return new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

interface PaymentModeStatusProps {
  mode: 'test' | 'live';
  allowLivePayments: boolean;
  paymentsEnabled: boolean;
  reason?: string;
}

export function CheckoutView({
  authenticatedUser,
  paymentStatus,
}: {
  authenticatedUser: AuthenticatedUserProps;
  paymentStatus?: PaymentModeStatusProps;
}) {
  const router = useRouter();
  const { cart, cartTotal, clearCart } = useCart();
  const paymentsEnabled = paymentStatus?.paymentsEnabled ?? true;
  const effectiveMode = paymentStatus?.mode ?? 'test';

  const [couponCode, setCouponCode] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discount: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const submittingRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<{
    orderId: string;
    orderNumber: string;
    message: string;
    uncertain?: boolean;
  } | null>(null);

  const couponDiscountAmount = appliedCoupon?.discount ?? 0;
  const finalPayable = Math.max(0, cartTotal - couponDiscountAmount);
  const expectedAmountPaise = Math.round(finalPayable * 100);

  const normalizedCoupon = (appliedCoupon?.code || '').trim().toUpperCase() || 'NONE';
  const idempotencyKey = useMemo(
    () =>
      `chk_${authenticatedUser.id}_${cart.map((c) => c.courseId).sort().join('_')}_${normalizedCoupon}_${expectedAmountPaise}`,
    [authenticatedUser.id, cart, normalizedCoupon, expectedAmountPaise]
  );

  const handleApplyCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!couponCode.trim() || cart.length === 0) return;
    setError(null);
    const res = await quoteCouponAction(
      cart.map((c) => c.courseId),
      couponCode.trim()
    );
    if (res.success && res.couponCode) {
      setAppliedCoupon({ code: res.couponCode, discount: res.couponDiscount || 0 });
    } else {
      setAppliedCoupon(null);
      setError(res.error || 'Invalid coupon code.');
    }
  };

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentsEnabled) {
      setError(
        paymentStatus?.reason ||
          'LIVE MODE PREPARED — PAYMENTS DISABLED. Payment creation is currently disabled in this environment.'
      );
      return;
    }
    if (submittingRef.current || loading) {
      return;
    }
    if (cart.length === 0) {
      setError('Your cart is empty.');
      return;
    }

    submittingRef.current = true;
    setLoading(true);
    setError(null);
    setStatusNotice(null);

    try {
      const res = await processCheckoutAction({
        items: cart.map((it) => ({ courseId: it.courseId })),
        couponCode: appliedCoupon?.code,
        idempotencyKey,
      });

      if (!res.success || !res.orderId) {
        if (res.requiresAuth) {
          router.push('/register?redirectTo=/checkout');
          return;
        }
        setError(res.error || 'Could not initialize order.');
        return;
      }

      if (res.paymentBlocked || res.uncertainState || !res.razorpayOrderId || !res.razorpayKeyId) {
        setStatusNotice({
          orderId: res.orderId,
          orderNumber: res.orderNumber || res.orderId,
          uncertain: res.uncertainState,
          message:
            res.message ||
            'Order preserved as pending. Complete or retry payment from My Orders & Payments.',
        });
        return;
      }

      if (res.amountPaise !== expectedAmountPaise) {
        setError(
          'Course pricing was updated since you opened checkout. Please refresh the page before paying.'
        );
        return;
      }

      const loaded = await loadRazorpayScript();
      if (!loaded || !window.Razorpay) {
        setStatusNotice({
          orderId: res.orderId,
          orderNumber: res.orderNumber || res.orderId,
          message:
            'Order created. Unable to load Razorpay checkout script; you can retry payment from My Orders & Payments.',
        });
        return;
      }

      const rzp = new window.Razorpay({
        key: res.razorpayKeyId,
        amount: res.amountPaise,
        currency: 'INR',
        name: 'YSM Infotech LMS',
        description: `Order ${res.orderNumber}`,
        order_id: res.razorpayOrderId,
        prefill: {
          name: authenticatedUser.name,
          email: authenticatedUser.email,
          contact: authenticatedUser.phone,
        },
        theme: { color: '#094860' },
        handler: async (resp: {
          razorpay_payment_id: string;
          razorpay_order_id: string;
          razorpay_signature: string;
        }) => {
          const ver = await verifyPaymentAction({
            orderId: res.orderId!,
            razorpayPaymentId: resp.razorpay_payment_id,
            razorpayOrderId: resp.razorpay_order_id,
            razorpaySignature: resp.razorpay_signature,
          });
          if (ver.success) {
            clearCart();
            router.push(`/checkout/success?orderId=${res.orderId}`);
          } else if (ver.pendingVerification) {
            setStatusNotice({
              orderId: res.orderId!,
              orderNumber: res.orderNumber || res.orderId!,
              uncertain: true,
              message:
                ver.error ||
                'Payment verification is in progress. Please do not make another payment until the transaction is checked.',
            });
          } else {
            setError(ver.error || 'Payment signature verification failed.');
          }
        },
        modal: {
          ondismiss: async () => {
            await reportCheckoutOutcomeAction({
              orderId: res.orderId!,
              razorpayOrderId: res.razorpayOrderId,
              outcome: 'cancelled',
              errorDescription: 'Checkout modal closed by student before payment completion.',
            });
            setStatusNotice({
              orderId: res.orderId!,
              orderNumber: res.orderNumber || res.orderId!,
              message:
                'Payment was cancelled. Your order has been saved so you can retry payment anytime from My Orders.',
            });
          },
        },
      });

      rzp.on('payment.failed', async (failResp) => {
        await reportCheckoutOutcomeAction({
          orderId: res.orderId!,
          razorpayOrderId: res.razorpayOrderId,
          razorpayPaymentId: failResp.error?.metadata?.payment_id,
          outcome: 'failed',
          errorCode: failResp.error?.code,
          errorDescription: failResp.error?.description,
        });
        setError(
          failResp.error?.description ||
            'Payment failed. Your order is preserved — you can retry payment or use another method.'
        );
      });

      rzp.open();
    } catch {
      setError('An error occurred during checkout processing.');
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  };

  if (cart.length === 0 && !statusNotice) {
    return (
      <div className="py-20 bg-[#F2F8FA] min-h-[70vh] flex items-center justify-center">
        <Container className="text-center max-w-md">
          <h2 className="text-2xl font-bold text-[#082734] mb-2">Your cart is empty</h2>
          <p className="text-sm text-[#4C6670] mb-6">
            Explore our courses or check your existing orders and payment history.
          </p>
          <div className="flex items-center justify-center gap-3">
            <Link
              href="/courses"
              className="inline-flex items-center justify-center py-3 px-6 rounded-xl font-semibold text-sm bg-[#094860] text-white hover:bg-[#073649]"
            >
              Browse Courses
            </Link>
            <Link
              href="/learning/orders"
              className="inline-flex items-center justify-center py-3 px-5 rounded-xl font-semibold text-sm border border-[#D7E7ED] bg-white text-[#082734]"
            >
              My Orders
            </Link>
          </div>
        </Container>
      </div>
    );
  }

  return (
    <div className="py-12 sm:py-16 bg-[#F2F8FA] min-h-[80vh]">
      <Container>
        <div className="max-w-5xl mx-auto">
          <div className="mb-8">
            <span className="font-mono text-xs uppercase tracking-wider text-[#094860] font-bold block mb-1">
              {effectiveMode === 'live'
                ? paymentsEnabled
                  ? 'SECURE RAZORPAY LIVE CHECKOUT'
                  : 'LIVE MODE PREPARED — PAYMENTS DISABLED'
                : paymentsEnabled
                ? 'SECURE RAZORPAY TEST MODE CHECKOUT'
                : 'PAYMENT CONFIGURATION REQUIRED'}
            </span>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#082734]">
              Complete Your Enrollment
            </h1>
          </div>

          {!paymentsEnabled && (
            <div
              role="status"
              className="mb-6 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950 leading-relaxed"
            >
              <p className="font-bold text-amber-900">
                {effectiveMode === 'live'
                  ? 'LIVE MODE PREPARED — PAYMENTS DISABLED'
                  : 'Checkout Payments Temporarily Disabled'}
              </p>
              <p className="mt-1">
                {paymentStatus?.reason ||
                  'Real payment creation is currently disabled in this environment.'}
              </p>
            </div>
          )}

          {statusNotice && (
            <div
              className={`mb-6 rounded-2xl border p-5 text-sm space-y-2 ${
                statusNotice.uncertain
                  ? 'bg-amber-50 border-amber-200 text-amber-950'
                  : 'bg-white border-[#D7E7ED] text-[#082734]'
              }`}
            >
              <div className="font-bold">
                Order Reference: <span className="font-mono">{statusNotice.orderNumber}</span>
              </div>
              <p className="text-xs leading-relaxed">{statusNotice.message}</p>
              <div className="pt-1 flex flex-wrap gap-3">
                <Link
                  href="/learning/orders"
                  className="px-4 py-2 rounded-lg bg-[#094860] text-white text-xs font-bold"
                >
                  Open My Orders &amp; Payments
                </Link>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Authenticated Student Details */}
            <div className="lg:col-span-7 space-y-6">
              <form
                onSubmit={handleCheckout}
                className="p-6 sm:p-8 rounded-2xl bg-white border border-[#D7E7ED] shadow-xs space-y-5 text-left"
              >
                <div className="flex items-center justify-between border-b border-[#D7E7ED] pb-3">
                  <h2 className="text-base font-bold text-[#082734]">
                    Authenticated Student Account
                  </h2>
                  <span className="text-[11px] font-mono text-emerald-700 font-semibold">
                    Verified Session
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div className="p-3 rounded-xl bg-[#F2F8FA] border border-[#D7E7ED]">
                    <span className="text-[#4C6670] block">Student Name</span>
                    <span className="font-bold text-[#082734]">{authenticatedUser.name}</span>
                  </div>
                  <div className="p-3 rounded-xl bg-[#F2F8FA] border border-[#D7E7ED]">
                    <span className="text-[#4C6670] block">Registered Email</span>
                    <span className="font-bold text-[#082734]">{authenticatedUser.email}</span>
                  </div>
                </div>

                {error && (
                  <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading || !paymentsEnabled}
                  className="w-full py-3.5 px-6 rounded-xl font-bold text-sm bg-[#094860] text-white hover:bg-[#073649] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {loading
                    ? 'Preparing Order & Gateway...'
                    : !paymentsEnabled
                    ? effectiveMode === 'live'
                      ? 'Live Payments Disabled'
                      : 'Payments Unavailable'
                    : `Pay ₹${finalPayable.toLocaleString('en-IN')} with Razorpay`}
                </button>
              </form>
            </div>

            {/* Order Summary & Server-Validated Coupon */}
            <div className="lg:col-span-5 space-y-5">
              <div className="p-6 rounded-2xl bg-white border border-[#D7E7ED] shadow-xs space-y-4">
                <h2 className="text-base font-bold text-[#082734] border-b border-[#D7E7ED] pb-3">
                  Order Summary ({cart.length})
                </h2>

                <div className="space-y-3 text-xs">
                  {cart.map((item) => (
                    <div key={item.courseId} className="flex justify-between gap-3">
                      <span className="font-semibold text-[#082734]">{item.title}</span>
                      <span className="font-mono font-bold text-[#082734] shrink-0">
                        ₹{(item.discountPrice ?? item.price).toLocaleString('en-IN')}
                      </span>
                    </div>
                  ))}
                </div>

                <form onSubmit={handleApplyCoupon} className="pt-3 border-t border-[#D7E7ED] flex gap-2">
                  <input
                    type="text"
                    value={couponCode}
                    onChange={(e) => setCouponCode(e.target.value)}
                    placeholder="Coupon code"
                    className="flex-1 px-3 py-2 rounded-lg border border-[#D7E7ED] text-xs uppercase"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg bg-[#062C3C] text-white text-xs font-bold cursor-pointer"
                  >
                    Apply
                  </button>
                </form>

                {appliedCoupon && (
                  <div className="text-xs text-emerald-700 font-semibold flex justify-between">
                    <span>Coupon ({appliedCoupon.code})</span>
                    <span>-₹{appliedCoupon.discount.toLocaleString('en-IN')}</span>
                  </div>
                )}

                <div className="pt-3 border-t border-[#D7E7ED] flex justify-between items-center">
                  <span className="text-sm font-bold text-[#082734]">Total Payable</span>
                  <span className="text-xl font-bold text-[#094860]">
                    ₹{finalPayable.toLocaleString('en-IN')}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </Container>
    </div>
  );
}
