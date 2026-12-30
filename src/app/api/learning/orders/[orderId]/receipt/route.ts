import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth/session';
import { getPool } from '@/lib/db/postgres';
import { buildPaymentReceiptPdf, type ReceiptLineItem } from '@/lib/payments/receipt-pdf';
import { computeAuthoritativePricingSummary } from '@/lib/payments/pricing-summary';
import { formatIstDate, formatIstDateTime, formatIstTime } from '@/lib/payments/format-ist';

export const dynamic = 'force-dynamic';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ orderId: string }> }
) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }

  const { orderId } = await context.params;
  const cleanOrderId = (orderId || '').trim();
  if (!cleanOrderId) {
    return NextResponse.json({ error: 'Invalid order reference.' }, { status: 400 });
  }

  const pool = getPool();
  if (!pool) {
    return NextResponse.json({ error: 'Database unavailable.' }, { status: 503 });
  }

  // Fetch authoritative order joined with the owning student's account record
  const orderRes = await pool.query<{
    id: string;
    order_number: string;
    user_id: string;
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
    `SELECT o.id, o.order_number, o.user_id, o.course_title, o.delivery_type::text AS delivery_type,
            o.base_price, o.discount_amount, o.coupon_code, o.total_amount, o.currency, o.status::text AS status,
            o.created_at, u.name AS user_name, u.email AS user_email
     FROM public.orders o
     LEFT JOIN public.users u ON u.id = o.user_id
     WHERE o.id = $1
     LIMIT 1`,
    [cleanOrderId]
  );

  const order = orderRes.rows[0];
  if (!order) {
    return NextResponse.json({ error: 'Order not found.' }, { status: 404 });
  }

  // Strict ownership check (prevent IDOR / cross-student receipt access)
  if (order.user_id !== session.user.id && session.user.role !== 'admin') {
    return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
  }

  // Only verified completed/paid orders can generate a paid receipt
  if (order.status !== 'completed') {
    return NextResponse.json(
      { error: 'A paid receipt is only available for verified, completed payments.' },
      { status: 409 }
    );
  }

  // Fetch authoritative payment record (including captured amount)
  const payRes = await pool.query<{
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
  );
  const payment = payRes.rows[0];
  const paidAt = payment?.captured_at ? new Date(payment.captured_at) : null;
  const paidDateStr = formatIstDate(paidAt);
  const paidTimeStr = formatIstTime(paidAt);
  const generatedFull = formatIstDateTime(new Date());

  // Fetch multi-course line items (graceful fallback to primary order course)
  let items: ReceiptLineItem[] = [];
  try {
    const itemsRes = await pool.query<{
      course_title: string;
      delivery_type: string | null;
      unit_price: string;
      discount_amount: string;
      final_price: string;
    }>(
      `SELECT course_title, delivery_type::text AS delivery_type, unit_price, discount_amount, final_price
       FROM public.order_items
       WHERE order_id = $1`,
      [order.id]
    );
    items = itemsRes.rows.map((it) => ({
      courseTitle: it.course_title,
      deliveryType: it.delivery_type || undefined,
      unitPrice: Number(it.unit_price),
      discountAmount: Number(it.discount_amount),
      finalPrice: Number(it.final_price),
    }));
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    if (code !== '42P01') throw err;
  }

  const pricing = computeAuthoritativePricingSummary({
    orderBasePrice: Number(order.base_price),
    orderCouponDiscount: Number(order.discount_amount),
    couponCode: order.coupon_code,
    orderTotalAmount: Number(order.total_amount),
    capturedPaymentAmount: payment?.amount != null ? Number(payment.amount) : null,
    currency: order.currency || 'INR',
    orderItems: items,
  });

  if (items.length === 0) {
    items = [
      {
        courseTitle: order.course_title,
        deliveryType: order.delivery_type || undefined,
        unitPrice: Number(order.base_price),
        discountAmount: 0,
        finalPrice: Number(order.total_amount),
      },
    ];
  }

  const safeOrderNum = order.order_number.replace(/[^A-Za-z0-9-_]/g, '');
  const pdfBytes = buildPaymentReceiptPdf({
    receiptNumber: `RCPT-${safeOrderNum}`,
    orderNumber: order.order_number,
    razorpayPaymentId: payment?.razorpay_payment_id || 'Verified via Razorpay',
    paymentDateIst: paidDateStr,
    paymentTimeIst: paidTimeStr,
    studentName: order.user_name || session.user.name || 'Student',
    studentEmail: order.user_email || (order.user_id === session.user.id ? session.user.email : ''),
    items,
    pricing,
    paymentMethod: payment?.method ? payment.method.toUpperCase() : 'Razorpay',
    generatedAtIst: generatedFull,
    supportEmail: 'info@ysminfotech.com',
    officialWebsite: 'https://ysminfotech.com',
  });

  const buffer = Buffer.from(pdfBytes);
  return new NextResponse(buffer, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="YSM-Infotech-Receipt-${safeOrderNum}.pdf"`,
      'Content-Length': String(buffer.byteLength),
      'Cache-Control': 'private, no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
