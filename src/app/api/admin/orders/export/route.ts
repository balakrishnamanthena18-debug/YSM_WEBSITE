import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth/session';
import { getAdminOrdersAuditPage } from '@/lib/admin/orders-audit';
import { formatIstDateTime } from '@/lib/payments/format-ist';

export const dynamic = 'force-dynamic';

/** Neutralize spreadsheet formula injection and properly RFC-4180 quote values. */
function csvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

function deliveryLabel(raw?: string): string {
  if (raw === 'LIVE_INSTRUCTOR_LED') return 'Live Training';
  if (raw === 'RECORDED_SELF_PACED') return 'E-Learning';
  return raw || 'Not recorded';
}

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }
  if (session.user.role !== 'admin') {
    return NextResponse.json({ error: 'Admin access required.' }, { status: 403 });
  }

  const sp = req.nextUrl.searchParams;
  const pageResult = await getAdminOrdersAuditPage({
    search: sp.get('search') || undefined,
    status: sp.get('status') || undefined,
    dateFrom: sp.get('dateFrom') || undefined,
    dateTo: sp.get('dateTo') || undefined,
    paymentMethod: sp.get('paymentMethod') || undefined,
    courseId: sp.get('courseId') || undefined,
    deliveryType: sp.get('deliveryType') || undefined,
    page: 1,
    pageSize: 100,
  });

  // Cap export rows cleanly while warning via header if truncated
  const rows = pageResult.items;

  const headers = [
    'Order Reference',
    'Student Name',
    'Student Email',
    'Course(s)',
    'Delivery Mode',
    'Order Timestamp (IST)',
    'Payment Timestamp (IST)',
    'Original MRP (INR)',
    'Course Discount (INR)',
    'Coupon Code',
    'Coupon Discount (INR)',
    'Final Payable (INR)',
    'Captured Amount (INR)',
    'Payment Method',
    'Payment Status',
    'Order Status',
    'Enrollment Status',
    'Razorpay Order ID',
    'Razorpay Payment ID',
    'Refund Amount (INR)',
  ];

  const lines: string[] = [headers.map(csvCell).join(',')];

  for (const o of rows) {
    const courseNames =
      o.items.length > 0 ? o.items.map((it) => it.courseTitle).join(' | ') : o.courseTitle;
    const deliveryModes =
      o.items.length > 0
        ? Array.from(new Set(o.items.map((it) => deliveryLabel(it.deliveryType)))).join(' | ')
        : deliveryLabel(o.deliveryType);

    lines.push(
      [
        o.orderNumber,
        o.studentName,
        o.studentEmail,
        courseNames,
        deliveryModes,
        formatIstDateTime(o.createdAt),
        formatIstDateTime(o.paymentCapturedAt),
        o.pricing.originalMrpTotal !== null ? o.pricing.originalMrpTotal.toFixed(2) : 'Not recorded',
        o.pricing.courseDiscountTotal !== null
          ? o.pricing.courseDiscountTotal.toFixed(2)
          : 'Not recorded',
        o.pricing.couponCode || '',
        o.pricing.couponDiscount.toFixed(2),
        o.pricing.finalPayableAmount.toFixed(2),
        o.pricing.capturedPaymentAmount !== null
          ? o.pricing.capturedPaymentAmount.toFixed(2)
          : 'Not recorded',
        o.paymentMethod ? o.paymentMethod.toUpperCase() : 'Not recorded',
        o.paymentStatus || 'Not recorded',
        o.status,
        o.enrollmentStatus,
        o.razorpayOrderId || '',
        o.razorpayPaymentId || '',
        o.totalRefundedAmount.toFixed(2),
      ]
        .map(csvCell)
        .join(',')
    );
  }

  // UTF-8 BOM for clean Microsoft Excel rendering
  const csvBody = `\uFEFF${lines.join('\r\n')}`;
  const dateStamp = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(
    new Date()
  );

  return new NextResponse(csvBody, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="YSM-Infotech-Orders-Audit-${dateStamp}.csv"`,
      'Cache-Control': 'private, no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
      'X-Export-Total-Matched': String(pageResult.total),
      'X-Export-Rows-Included': String(rows.length),
    },
  });
}
