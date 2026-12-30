import { getPool } from '@/lib/db/postgres';
import {
  computeAuthoritativePricingSummary,
  type AuthoritativePricingSummary,
  type HistoricalOrderItemInput,
} from '@/lib/payments/pricing-summary';

export interface AdminOrdersAuditFilters {
  search?: string;
  status?: string;
  dateFrom?: string;
  dateTo?: string;
  paymentMethod?: string;
  courseId?: string;
  deliveryType?: string;
  page?: number;
  pageSize?: number;
}

export interface AuditOrderItem {
  id: string;
  courseId: string;
  courseTitle: string;
  deliveryType: string;
  unitPrice: number;
  discountAmount: number;
  finalPrice: number;
  enrollmentStatus: string | null;
  enrolledAt: string | null;
}

export interface AuditPaymentAttempt {
  id: string;
  attemptNumber: number;
  idempotencyKey: string | null;
  razorpayOrderId: string | null;
  razorpayPaymentId: string | null;
  status: string;
  method: string | null;
  amount: number;
  currency: string;
  errorCode: string | null;
  errorDescription: string | null;
  verifiedVia: string | null;
  verifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuditRefund {
  id: string;
  paymentId: string;
  amount: number;
  reason: string | null;
  processedByAdminId: string;
  createdAt: string;
}

export interface AuditEmailEvent {
  id: string;
  eventKey: string;
  category: string;
  status: string;
  attempts: number;
  createdAt: string;
  sentAt: string | null;
}

export interface AuditOrderRecord {
  id: string;
  orderNumber: string;
  receiptNumber: string;
  userId: string;
  studentName: string;
  studentEmail: string;
  courseId: string;
  courseTitle: string;
  deliveryType: string;
  status: string;
  currency: string;
  razorpayOrderId: string | null;
  idempotencyKey: string | null;
  createdAt: string;
  updatedAt: string;
  // Authoritative captured payment snapshot (if captured)
  paymentId: string | null;
  razorpayPaymentId: string | null;
  paymentStatus: string | null;
  paymentMethod: string | null;
  paymentCapturedAt: string | null;
  paymentAmount: number | null;
  // Related records
  items: AuditOrderItem[];
  attempts: AuditPaymentAttempt[];
  refunds: AuditRefund[];
  totalRefundedAmount: number;
  emailEvents: AuditEmailEvent[];
  enrollmentStatus: string;
  enrolledAt: string | null;
  // Authoritative shared pricing summary
  pricing: AuthoritativePricingSummary;
}

export interface AdminOrdersAuditSummary {
  totalOrders: number;
  completedOrders: number;
  pendingOrders: number;
  failedOrders: number;
  cancelledOrders: number;
  refundedOrders: number;
  /** Sum of order.total_amount for non-cancelled/non-failed orders (for distinction). */
  grossOrderValue: number;
  /** Captured non-refunded payment revenue ONLY (never pending or failed). */
  totalRealizedRevenue: number;
  /** Sum of order.total_amount for pending orders. */
  pendingValue: number;
  /** Total discounts given (order_items.discount_amount + orders.discount_amount) on completed/refunded orders. */
  totalDiscountsGiven: number;
  /** Total refunded amount from public.refunds. */
  totalRefundAmount: number;
}

export interface AdminOrdersFilterOptions {
  courses: Array<{ id: string; title: string }>;
  paymentMethods: string[];
}

export interface AdminOrdersAuditPageResult {
  items: AuditOrderRecord[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

const VALID_STATUSES = new Set(['completed', 'pending', 'failed', 'cancelled', 'refunded']);
const VALID_DELIVERY = new Set(['RECORDED_SELF_PACED', 'LIVE_INSTRUCTOR_LED']);

function sanitizeIsoDate(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  return trimmed;
}

function toIsoOrNull(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  const d = val instanceof Date ? val : new Date(val);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function buildFilterWhere(filters: AdminOrdersAuditFilters): {
  whereSql: string;
  params: unknown[];
} {
  const conditions: string[] = [];
  const params: unknown[] = [];

  const search = (filters.search || '').trim();
  if (search) {
    params.push(`%${search}%`);
    const p = `$${params.length}`;
    conditions.push(`(
      o.order_number ILIKE ${p}
      OR o.id ILIKE ${p}
      OR COALESCE(o.razorpay_order_id, '') ILIKE ${p}
      OR COALESCE(u.name, '') ILIKE ${p}
      OR COALESCE(u.email, '') ILIKE ${p}
      OR EXISTS (
        SELECT 1 FROM public.payments sp
        WHERE sp.order_id = o.id AND sp.razorpay_payment_id ILIKE ${p}
      )
      OR EXISTS (
        SELECT 1 FROM public.payment_attempts spa
        WHERE spa.order_id = o.id
          AND (COALESCE(spa.razorpay_payment_id, '') ILIKE ${p} OR COALESCE(spa.razorpay_order_id, '') ILIKE ${p})
      )
    )`);
  }

  const status = (filters.status || '').trim().toLowerCase();
  if (status && VALID_STATUSES.has(status)) {
    params.push(status);
    conditions.push(`o.status::text = $${params.length}`);
  }

  const dateFrom = sanitizeIsoDate(filters.dateFrom);
  if (dateFrom) {
    params.push(`${dateFrom}T00:00:00+05:30`);
    conditions.push(`o.created_at >= $${params.length}::timestamptz`);
  }

  const dateTo = sanitizeIsoDate(filters.dateTo);
  if (dateTo) {
    params.push(`${dateTo}T23:59:59.999+05:30`);
    conditions.push(`o.created_at <= $${params.length}::timestamptz`);
  }

  const paymentMethod = (filters.paymentMethod || '').trim().toLowerCase();
  if (paymentMethod) {
    params.push(paymentMethod);
    conditions.push(`EXISTS (
      SELECT 1 FROM public.payments mp
      WHERE mp.order_id = o.id AND LOWER(COALESCE(mp.method, '')) = $${params.length}
    )`);
  }

  const courseId = (filters.courseId || '').trim();
  if (courseId) {
    params.push(courseId);
    const p = `$${params.length}`;
    conditions.push(`(
      o.course_id = ${p}
      OR EXISTS (
        SELECT 1 FROM public.order_items oi
        WHERE oi.order_id = o.id AND oi.course_id = ${p}
      )
    )`);
  }

  const deliveryType = (filters.deliveryType || '').trim();
  if (deliveryType && VALID_DELIVERY.has(deliveryType)) {
    params.push(deliveryType);
    const p = `$${params.length}`;
    conditions.push(`(
      o.delivery_type::text = ${p}
      OR EXISTS (
        SELECT 1 FROM public.order_items oi
        WHERE oi.order_id = o.id AND oi.delivery_type = ${p}
      )
    )`);
  }

  return {
    whereSql: conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '',
    params,
  };
}

export async function getAdminOrdersAuditSummary(): Promise<AdminOrdersAuditSummary> {
  const pool = getPool();
  if (!pool) {
    return {
      totalOrders: 0,
      completedOrders: 0,
      pendingOrders: 0,
      failedOrders: 0,
      cancelledOrders: 0,
      refundedOrders: 0,
      grossOrderValue: 0,
      totalRealizedRevenue: 0,
      pendingValue: 0,
      totalDiscountsGiven: 0,
      totalRefundAmount: 0,
    };
  }

  const [orderCountsRes, capturedRes, refundRes, itemDiscountRes] = await Promise.all([
    pool.query<{
      total_orders: number;
      completed_orders: number;
      pending_orders: number;
      failed_orders: number;
      cancelled_orders: number;
      refunded_orders: number;
      gross_order_value: string;
      pending_value: string;
      coupon_discounts_completed: string;
    }>(`
      SELECT
        COUNT(*)::int AS total_orders,
        COUNT(*) FILTER (WHERE status::text = 'completed')::int AS completed_orders,
        COUNT(*) FILTER (WHERE status::text = 'pending')::int AS pending_orders,
        COUNT(*) FILTER (WHERE status::text = 'failed')::int AS failed_orders,
        COUNT(*) FILTER (WHERE status::text = 'cancelled')::int AS cancelled_orders,
        COUNT(*) FILTER (WHERE status::text = 'refunded')::int AS refunded_orders,
        COALESCE(SUM(total_amount) FILTER (WHERE status::text IN ('completed', 'pending', 'refunded')), 0)::text AS gross_order_value,
        COALESCE(SUM(total_amount) FILTER (WHERE status::text = 'pending'), 0)::text AS pending_value,
        COALESCE(SUM(discount_amount) FILTER (WHERE status::text IN ('completed', 'refunded')), 0)::text AS coupon_discounts_completed
      FROM public.orders
    `),
    pool.query<{ captured_completed_total: string }>(`
      SELECT COALESCE(SUM(p.amount), 0)::text AS captured_completed_total
      FROM public.payments p
      INNER JOIN public.orders o ON o.id = p.order_id
      WHERE p.status::text = 'captured'
        AND o.status::text = 'completed'
    `),
    pool.query<{ total_refunds: string; completed_order_refunds: string }>(`
      SELECT
        COALESCE(SUM(r.amount), 0)::text AS total_refunds,
        COALESCE(SUM(r.amount) FILTER (WHERE o.status::text = 'completed'), 0)::text AS completed_order_refunds
      FROM public.refunds r
      LEFT JOIN public.orders o ON o.id = r.order_id
    `).catch(() => ({ rows: [{ total_refunds: '0', completed_order_refunds: '0' }] })),
    pool.query<{ item_discounts_completed: string }>(`
      SELECT COALESCE(SUM(oi.discount_amount), 0)::text AS item_discounts_completed
      FROM public.order_items oi
      INNER JOIN public.orders o ON o.id = oi.order_id
      WHERE o.status::text IN ('completed', 'refunded')
    `).catch(() => ({ rows: [{ item_discounts_completed: '0' }] })),
  ]);

  const oc = orderCountsRes.rows[0];
  const capturedCompleted = Number(capturedRes.rows[0]?.captured_completed_total || 0);
  const completedOrderRefunds = Number(refundRes.rows[0]?.completed_order_refunds || 0);
  const totalRefundAmount = Number(refundRes.rows[0]?.total_refunds || 0);
  const couponDiscounts = Number(oc?.coupon_discounts_completed || 0);
  const itemDiscounts = Number(itemDiscountRes.rows[0]?.item_discounts_completed || 0);

  return {
    totalOrders: Number(oc?.total_orders || 0),
    completedOrders: Number(oc?.completed_orders || 0),
    pendingOrders: Number(oc?.pending_orders || 0),
    failedOrders: Number(oc?.failed_orders || 0),
    cancelledOrders: Number(oc?.cancelled_orders || 0),
    refundedOrders: Number(oc?.refunded_orders || 0),
    grossOrderValue: Math.round(Number(oc?.gross_order_value || 0) * 100) / 100,
    totalRealizedRevenue: Math.max(0, Math.round((capturedCompleted - completedOrderRefunds) * 100) / 100),
    pendingValue: Math.round(Number(oc?.pending_value || 0) * 100) / 100,
    totalDiscountsGiven: Math.round((itemDiscounts + couponDiscounts) * 100) / 100,
    totalRefundAmount: Math.round(totalRefundAmount * 100) / 100,
  };
}

export async function getAdminOrdersFilterOptions(): Promise<AdminOrdersFilterOptions> {
  const pool = getPool();
  if (!pool) return { courses: [], paymentMethods: [] };

  const [coursesRes, methodsRes] = await Promise.all([
    pool.query<{ id: string; title: string }>(`
      SELECT DISTINCT course_id AS id, course_title AS title
      FROM public.orders
      ORDER BY course_title ASC
    `),
    pool.query<{ method: string }>(`
      SELECT DISTINCT LOWER(method) AS method
      FROM public.payments
      WHERE method IS NOT NULL AND TRIM(method) <> ''
      ORDER BY method ASC
    `),
  ]);

  return {
    courses: coursesRes.rows,
    paymentMethods: methodsRes.rows.map((r) => r.method),
  };
}

export async function getAdminOrdersAuditPage(
  filters: AdminOrdersAuditFilters
): Promise<AdminOrdersAuditPageResult> {
  const pool = getPool();
  const allowedSizes = new Set([10, 25, 50, 100]);
  const rawSize = Number(filters.pageSize || 25);
  const pageSize = allowedSizes.has(rawSize) ? rawSize : 25;
  const page = Math.max(1, Number(filters.page || 1) || 1);

  if (!pool) {
    return { items: [], total: 0, page, pageSize, totalPages: 1 };
  }

  const { whereSql, params } = buildFilterWhere(filters);

  const countRes = await pool.query<{ total: number }>(
    `SELECT COUNT(*)::int AS total
     FROM public.orders o
     LEFT JOIN public.users u ON u.id = o.user_id
     ${whereSql}`,
    params
  );
  const total = Number(countRes.rows[0]?.total || 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const offset = (safePage - 1) * pageSize;

  const pageParams = [...params, pageSize, offset];
  const ordersRes = await pool.query<{
    id: string;
    order_number: string;
    user_id: string;
    course_id: string;
    course_title: string;
    delivery_type: string;
    base_price: string;
    discount_amount: string;
    coupon_code: string | null;
    total_amount: string;
    currency: string;
    status: string;
    razorpay_order_id: string | null;
    idempotency_key: string | null;
    created_at: Date;
    updated_at: Date;
    user_name: string | null;
    user_email: string | null;
  }>(
    `SELECT
       o.id, o.order_number, o.user_id, o.course_id, o.course_title,
       o.delivery_type::text AS delivery_type,
       o.base_price, o.discount_amount, o.coupon_code, o.total_amount,
       o.currency, o.status::text AS status,
       o.razorpay_order_id, o.idempotency_key,
       o.created_at, o.updated_at,
       u.name AS user_name, u.email AS user_email
     FROM public.orders o
     LEFT JOIN public.users u ON u.id = o.user_id
     ${whereSql}
     ORDER BY o.created_at DESC
     LIMIT $${pageParams.length - 1} OFFSET $${pageParams.length}`,
    pageParams
  );

  const orderRows = ordersRes.rows;
  if (orderRows.length === 0) {
    return { items: [], total, page: safePage, pageSize, totalPages };
  }

  const orderIds = orderRows.map((o) => o.id);
  const userIds = Array.from(new Set(orderRows.map((o) => o.user_id)));

  // Batch fetch related historical records in parallel (strictly omitting signatures/secrets/raw payloads)
  const [itemsRes, paymentsRes, attemptsRes, refundsRes, enrollmentsRes, emailRes] =
    await Promise.all([
      pool
        .query<{
          id: string;
          order_id: string;
          course_id: string;
          course_title: string;
          delivery_type: string;
          unit_price: string;
          discount_amount: string;
          final_price: string;
        }>(
          `SELECT id, order_id, course_id, course_title, delivery_type, unit_price, discount_amount, final_price
           FROM public.order_items
           WHERE order_id = ANY($1::text[])
           ORDER BY created_at ASC`,
          [orderIds]
        )
        .catch(() => ({ rows: [] })),
      pool.query<{
        id: string;
        order_id: string;
        razorpay_payment_id: string;
        razorpay_order_id: string;
        amount: string;
        currency: string;
        status: string;
        method: string | null;
        captured_at: Date;
      }>(
        `SELECT id, order_id, razorpay_payment_id, razorpay_order_id, amount, currency,
                status::text AS status, method, captured_at
         FROM public.payments
         WHERE order_id = ANY($1::text[])
         ORDER BY captured_at DESC`,
        [orderIds]
      ),
      pool
        .query<{
          id: string;
          order_id: string;
          attempt_number: number;
          idempotency_key: string | null;
          razorpay_order_id: string | null;
          razorpay_payment_id: string | null;
          status: string;
          method: string | null;
          amount: string;
          currency: string;
          error_code: string | null;
          error_description: string | null;
          verified_via: string | null;
          verified_at: Date | null;
          created_at: Date;
          updated_at: Date;
        }>(
          `SELECT id, order_id, attempt_number, idempotency_key,
                  razorpay_order_id, razorpay_payment_id, status, method,
                  amount, currency, error_code, error_description, verified_via,
                  verified_at, created_at, updated_at
           FROM public.payment_attempts
           WHERE order_id = ANY($1::text[])
           ORDER BY attempt_number ASC, created_at ASC`,
          [orderIds]
        )
        .catch(() => ({ rows: [] })),
      pool
        .query<{
          id: string;
          order_id: string;
          payment_id: string;
          amount: string;
          reason: string | null;
          processed_by_admin_id: string;
          created_at: Date;
        }>(
          `SELECT id, order_id, payment_id, amount, reason, processed_by_admin_id, created_at
           FROM public.refunds
           WHERE order_id = ANY($1::text[])
           ORDER BY created_at ASC`,
          [orderIds]
        )
        .catch(() => ({ rows: [] })),
      pool.query<{
        student_id: string;
        course_id: string;
        status: string;
        enrolled_at: Date;
      }>(
        `SELECT student_id, course_id, status::text AS status, enrolled_at
         FROM public.enrollments
         WHERE student_id = ANY($1::text[])`,
        [userIds]
      ),
      pool
        .query<{
          id: string;
          event_key: string;
          category: string;
          status: string;
          attempts: number;
          created_at: Date;
          sent_at: Date | null;
        }>(
          `SELECT id, event_key, category, status, attempts, created_at, sent_at
           FROM public.email_outbox
           WHERE category = 'payment_confirmation'
             AND EXISTS (
               SELECT 1 FROM unnest($1::text[]) AS oid
               WHERE event_key LIKE '%' || oid || '%'
             )
           ORDER BY created_at DESC`,
          [orderIds]
        )
        .catch(() => ({ rows: [] })),
    ]);

  // Index lookup maps
  const itemsByOrder = new Map<string, typeof itemsRes.rows>();
  for (const row of itemsRes.rows) {
    const arr = itemsByOrder.get(row.order_id) || [];
    arr.push(row);
    itemsByOrder.set(row.order_id, arr);
  }

  const paymentsByOrder = new Map<string, typeof paymentsRes.rows>();
  for (const row of paymentsRes.rows) {
    const arr = paymentsByOrder.get(row.order_id) || [];
    arr.push(row);
    paymentsByOrder.set(row.order_id, arr);
  }

  const attemptsByOrder = new Map<string, typeof attemptsRes.rows>();
  for (const row of attemptsRes.rows) {
    const arr = attemptsByOrder.get(row.order_id) || [];
    arr.push(row);
    attemptsByOrder.set(row.order_id, arr);
  }

  const refundsByOrder = new Map<string, typeof refundsRes.rows>();
  for (const row of refundsRes.rows) {
    const arr = refundsByOrder.get(row.order_id) || [];
    arr.push(row);
    refundsByOrder.set(row.order_id, arr);
  }

  const enrollmentMap = new Map<string, { status: string; enrolledAt: string }>();
  for (const row of enrollmentsRes.rows) {
    enrollmentMap.set(`${row.student_id}:${row.course_id}`, {
      status: row.status,
      enrolledAt: toIsoOrNull(row.enrolled_at) || '',
    });
  }

  const records: AuditOrderRecord[] = orderRows.map((o) => {
    const rawItems = itemsByOrder.get(o.id) || [];
    const orderPayments = paymentsByOrder.get(o.id) || [];
    const capturedPayment =
      orderPayments.find((p) => p.status === 'captured') || orderPayments[0] || null;
    const orderAttempts = attemptsByOrder.get(o.id) || [];
    const orderRefunds = refundsByOrder.get(o.id) || [];
    const totalRefundedAmount =
      Math.round(orderRefunds.reduce((s, r) => s + Number(r.amount || 0), 0) * 100) / 100;

    const historicalItems: HistoricalOrderItemInput[] = rawItems.map((it) => ({
      courseTitle: it.course_title,
      deliveryType: it.delivery_type,
      unitPrice: Number(it.unit_price),
      discountAmount: Number(it.discount_amount),
      finalPrice: Number(it.final_price),
    }));

    const pricing = computeAuthoritativePricingSummary({
      orderBasePrice: Number(o.base_price),
      orderCouponDiscount: Number(o.discount_amount),
      couponCode: o.coupon_code,
      orderTotalAmount: Number(o.total_amount),
      capturedPaymentAmount: capturedPayment ? Number(capturedPayment.amount) : null,
      currency: o.currency || 'INR',
      orderItems: historicalItems,
    });

    const items: AuditOrderItem[] = rawItems.map((it) => {
      const enr = enrollmentMap.get(`${o.user_id}:${it.course_id}`);
      return {
        id: it.id,
        courseId: it.course_id,
        courseTitle: it.course_title,
        deliveryType: it.delivery_type,
        unitPrice: Number(it.unit_price),
        discountAmount: Number(it.discount_amount),
        finalPrice: Number(it.final_price),
        enrollmentStatus: enr?.status || null,
        enrolledAt: enr?.enrolledAt || null,
      };
    });

    const primaryEnr =
      enrollmentMap.get(`${o.user_id}:${o.course_id}`) ||
      (items.find((i) => i.enrollmentStatus)?.enrollmentStatus
        ? {
            status: items.find((i) => i.enrollmentStatus)!.enrollmentStatus!,
            enrolledAt: items.find((i) => i.enrollmentStatus)!.enrolledAt || '',
          }
        : null);

    const matchingEmails: AuditEmailEvent[] = emailRes.rows
      .filter((e) => e.event_key.includes(o.id) || e.event_key.includes(o.order_number))
      .map((e) => ({
        id: e.id,
        eventKey: e.event_key,
        category: e.category,
        status: e.status,
        attempts: e.attempts,
        createdAt: toIsoOrNull(e.created_at) || '',
        sentAt: toIsoOrNull(e.sent_at),
      }));

    const safeOrderNum = o.order_number.replace(/[^A-Za-z0-9-_]/g, '');

    return {
      id: o.id,
      orderNumber: o.order_number,
      receiptNumber: `RCPT-${safeOrderNum}`,
      userId: o.user_id,
      studentName: o.user_name || 'Student',
      studentEmail: o.user_email || '',
      courseId: o.course_id,
      courseTitle: o.course_title,
      deliveryType: o.delivery_type,
      status: o.status,
      currency: o.currency || 'INR',
      razorpayOrderId: o.razorpay_order_id || capturedPayment?.razorpay_order_id || null,
      idempotencyKey: o.idempotency_key || null,
      createdAt: toIsoOrNull(o.created_at) || '',
      updatedAt: toIsoOrNull(o.updated_at) || '',
      paymentId: capturedPayment?.id || null,
      razorpayPaymentId: capturedPayment?.razorpay_payment_id || null,
      paymentStatus: capturedPayment?.status || null,
      paymentMethod: capturedPayment?.method || null,
      paymentCapturedAt: capturedPayment ? toIsoOrNull(capturedPayment.captured_at) : null,
      paymentAmount: capturedPayment ? Number(capturedPayment.amount) : null,
      items,
      attempts: orderAttempts.map((a) => ({
        id: a.id,
        attemptNumber: a.attempt_number,
        idempotencyKey: a.idempotency_key,
        razorpayOrderId: a.razorpay_order_id,
        razorpayPaymentId: a.razorpay_payment_id,
        status: a.status,
        method: a.method,
        amount: Number(a.amount),
        currency: a.currency,
        errorCode: a.error_code,
        errorDescription: a.error_description,
        verifiedVia: a.verified_via,
        verifiedAt: toIsoOrNull(a.verified_at),
        createdAt: toIsoOrNull(a.created_at) || '',
        updatedAt: toIsoOrNull(a.updated_at) || '',
      })),
      refunds: orderRefunds.map((r) => ({
        id: r.id,
        paymentId: r.payment_id,
        amount: Number(r.amount),
        reason: r.reason,
        processedByAdminId: r.processed_by_admin_id,
        createdAt: toIsoOrNull(r.created_at) || '',
      })),
      totalRefundedAmount,
      emailEvents: matchingEmails,
      enrollmentStatus: primaryEnr?.status || (o.status === 'completed' ? 'not_found' : 'pending'),
      enrolledAt: primaryEnr?.enrolledAt || null,
      pricing,
    };
  });

  return {
    items: records,
    total,
    page: safePage,
    pageSize,
    totalPages,
  };
}
