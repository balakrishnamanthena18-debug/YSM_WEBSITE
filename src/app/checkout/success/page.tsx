import React from 'react';
import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { getSession } from '@/lib/auth/session';
import { getPool } from '@/lib/db/postgres';
import { Navbar } from '@/components/Navbar';
import { Footer } from '@/components/Footer';
import { PaymentSuccessView, type ActivatedCourseItem } from '@/components/checkout/PaymentSuccessView';
import {
  computeAuthoritativePricingSummary,
  type HistoricalOrderItemInput,
} from '@/lib/payments/pricing-summary';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Enrollment Confirmed | YSM Infotech',
  description: 'Your payment verification status and activated course enrollment details.',
};

interface PageProps {
  searchParams: Promise<{ orderId?: string }>;
}

function formatIstFull(date: Date): string {
  const d = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
  const t = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date);
  return `${d}, ${t} IST`;
}

export default async function CheckoutSuccessPage({ searchParams }: PageProps) {
  const session = await getSession();
  if (!session) {
    redirect('/login');
  }

  const { orderId } = await searchParams;
  const cleanOrderId = (orderId || '').trim();
  if (!cleanOrderId) {
    redirect('/learning/orders');
  }

  const pool = getPool();
  if (!pool) {
    redirect('/learning/orders');
  }

  // Authoritative order joined with owning student record (never hardcoded placeholder email)
  const orderRes = await pool.query<{
    id: string;
    order_number: string;
    user_id: string;
    course_id: string;
    course_title: string;
    delivery_type: string | null;
    base_price: string;
    discount_amount: string;
    coupon_code: string | null;
    total_amount: string;
    currency: string;
    status: string;
    created_at: Date;
    user_name: string | null;
    user_email: string | null;
  }>(
    `SELECT o.id, o.order_number, o.user_id, o.course_id, o.course_title,
            o.delivery_type::text AS delivery_type, o.base_price, o.discount_amount, o.coupon_code,
            o.total_amount, o.currency, o.status::text AS status, o.created_at,
            u.name AS user_name, u.email AS user_email
     FROM public.orders o
     LEFT JOIN public.users u ON u.id = o.user_id
     WHERE o.id = $1
     LIMIT 1`,
    [cleanOrderId]
  );

  const orderRow = orderRes.rows[0];
  if (!orderRow) {
    redirect('/learning/orders');
  }
  const order = { ...orderRow, studentId: orderRow.user_id };

  // Security guard: fail closed on cross-student order snooping
  if (order.studentId !== session.user.id && session.user.role !== 'admin') {
    redirect('/learning');
  }

  const [payRes, enrolledRes] = await Promise.all([
    pool.query<{
      razorpay_payment_id: string | null;
      amount: string | null;
      method: string | null;
      captured_at: Date | null;
    }>(
      `SELECT razorpay_payment_id, amount, method, captured_at
       FROM public.payments
       WHERE order_id = $1 AND status = 'captured'
       ORDER BY captured_at DESC NULLS LAST
       LIMIT 1`,
      [order.id]
    ),
    pool.query<{ course_id: string }>(
      `SELECT course_id FROM public.enrollments WHERE student_id = $1 AND status = 'active'`,
      [order.user_id]
    ),
  ]);

  const enrolledSet = new Set(enrolledRes.rows.map((r) => r.course_id));
  const payment = payRes.rows[0];
  const paidDate = payment?.captured_at ? new Date(payment.captured_at) : new Date(order.created_at);

  let courses: ActivatedCourseItem[] = [];
  let historicalOrderItems: HistoricalOrderItemInput[] = [];
  try {
    const itemsRes = await pool.query<{
      id: string;
      course_id: string;
      course_title: string;
      delivery_type: string | null;
      unit_price: string;
      discount_amount: string;
      final_price: string;
    }>(
      `SELECT id, course_id, course_title, delivery_type::text AS delivery_type,
              unit_price, discount_amount, final_price
       FROM public.order_items
       WHERE order_id = $1`,
      [order.id]
    );
    historicalOrderItems = itemsRes.rows.map((it) => ({
      courseTitle: it.course_title,
      deliveryType: it.delivery_type,
      unitPrice: Number(it.unit_price),
      discountAmount: Number(it.discount_amount),
      finalPrice: Number(it.final_price),
    }));
    courses = itemsRes.rows.map((it) => ({
      id: it.id,
      courseId: it.course_id,
      courseTitle: it.course_title,
      deliveryType: it.delivery_type,
      enrolled: order.status === 'completed' && enrolledSet.has(it.course_id),
    }));
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    if (code !== '42P01') throw err;
  }

  const pricingSummary = computeAuthoritativePricingSummary({
    orderBasePrice: Number(order.base_price),
    orderCouponDiscount: Number(order.discount_amount),
    couponCode: order.coupon_code,
    orderTotalAmount: Number(order.total_amount),
    capturedPaymentAmount: payment?.amount != null ? Number(payment.amount) : null,
    currency: order.currency || 'INR',
    orderItems: historicalOrderItems,
  });

  if (courses.length === 0) {
    courses = [
      {
        id: `item_${order.id}`,
        courseId: order.course_id,
        courseTitle: order.course_title,
        deliveryType: order.delivery_type,
        enrolled: order.status === 'completed' && enrolledSet.has(order.course_id),
      },
    ];
  }

  const normalizedStatus =
    order.status === 'completed' ||
    order.status === 'pending' ||
    order.status === 'failed' ||
    order.status === 'cancelled' ||
    order.status === 'refunded'
      ? order.status
      : 'pending';

  return (
    <div className="min-h-screen flex flex-col bg-[#F2F8FA]">
      <Navbar />
      <main className="flex-1">
        <PaymentSuccessView
          orderId={order.id}
          orderNumber={order.order_number}
          status={normalizedStatus}
          studentName={order.user_name || (order.user_id === session.user.id ? session.user.name : 'Student')}
          studentEmail={order.user_email || (order.user_id === session.user.id ? session.user.email : '')}
          totalAmount={Number(order.total_amount)}
          currency={order.currency || 'INR'}
          paymentMethod={payment?.method ? payment.method.toUpperCase() : 'Razorpay'}
          razorpayPaymentId={payment?.razorpay_payment_id || null}
          paymentDateTimeIst={formatIstFull(paidDate)}
          courses={courses}
          pricing={pricingSummary}
        />
      </main>
      <Footer />
    </div>
  );
}
