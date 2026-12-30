import { getPool } from '@/lib/db/postgres';

export interface ReconciliationFilters {
  search?: string;
  status?: string;
  exceptionType?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  pageSize?: number;
}

export interface ReconciliationExceptionRow {
  id: string;
  orderId: string;
  orderNumber: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  courseId: string;
  courseTitle: string;
  couponCode: string | null;
  capturedAmount: number;
  currency: string;
  razorpayOrderId: string | null;
  razorpayPaymentId: string | null;
  paymentStatus: string | null;
  reservationStatus: string | null;
  enrollmentStatus: string;
  orderStatus: string;
  exceptionType: string;
  status: string;
  details: string;
  resolvedByAdmin: string | null;
  resolutionNote: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReconciliationSummary {
  migrationApplied: boolean;
  totalExceptions: number;
  openExceptions: number;
  fulfilledExceptions: number;
  refundApprovedExceptions: number;
  dismissedExceptions: number;
  totalCapturedAtRisk: number;
}

export interface CouponPolicySummaryRow {
  id: string;
  code: string;
  isActive: boolean;
  usageCount: number;
  maxUses: number | null;
  maxUsesPerUser: number | null;
  reservationTtlMinutes: number;
  restoreOnFullRefund: boolean;
  restoreOnPartialRefund: boolean;
  activeReservations: number;
  expiredReservations: number;
  releasedReservations: number;
  restoredRedemptions: number;
  availableCapacity: number | null;
}

export interface CouponReservationHistoryRow {
  id: string;
  couponCode: string;
  orderId: string;
  orderNumber: string;
  studentName: string;
  studentEmail: string;
  discountAmount: number;
  status: string;
  expiresAt: string;
  consumedAt: string | null;
  restoredAt: string | null;
  createdAt: string;
}

function isMissingRelationOrColumn(err: unknown): boolean {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';
  return code === '42P01' || code === '42703';
}

export async function getReconciliationSummary(): Promise<ReconciliationSummary> {
  const pool = getPool();
  if (!pool) {
    return {
      migrationApplied: false,
      totalExceptions: 0,
      openExceptions: 0,
      fulfilledExceptions: 0,
      refundApprovedExceptions: 0,
      dismissedExceptions: 0,
      totalCapturedAtRisk: 0,
    };
  }

  try {
    const res = await pool.query<{
      total: number;
      open_cnt: number;
      fulfilled_cnt: number;
      refund_cnt: number;
      dismissed_cnt: number;
      captured_at_risk: string;
    }>(`
      SELECT
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE e.status = 'open')::int AS open_cnt,
        COUNT(*) FILTER (WHERE e.status = 'fulfilled_by_admin')::int AS fulfilled_cnt,
        COUNT(*) FILTER (WHERE e.status = 'refund_approved')::int AS refund_cnt,
        COUNT(*) FILTER (WHERE e.status = 'dismissed')::int AS dismissed_cnt,
        COALESCE(SUM(COALESCE(p.amount, o.total_amount)) FILTER (WHERE e.status = 'open'), 0)::text AS captured_at_risk
      FROM public.payment_reconciliation_exceptions e
      LEFT JOIN public.orders o ON o.id = e.order_id
      LEFT JOIN LATERAL (
        SELECT amount FROM public.payments
        WHERE order_id = e.order_id AND status::text = 'captured'
        ORDER BY captured_at DESC LIMIT 1
      ) p ON TRUE
    `);
    const r = res.rows[0];
    return {
      migrationApplied: true,
      totalExceptions: Number(r?.total || 0),
      openExceptions: Number(r?.open_cnt || 0),
      fulfilledExceptions: Number(r?.fulfilled_cnt || 0),
      refundApprovedExceptions: Number(r?.refund_cnt || 0),
      dismissedExceptions: Number(r?.dismissed_cnt || 0),
      totalCapturedAtRisk: Number(r?.captured_at_risk || 0),
    };
  } catch (err) {
    if (isMissingRelationOrColumn(err)) {
      return {
        migrationApplied: false,
        totalExceptions: 0,
        openExceptions: 0,
        fulfilledExceptions: 0,
        refundApprovedExceptions: 0,
        dismissedExceptions: 0,
        totalCapturedAtRisk: 0,
      };
    }
    throw err;
  }
}

export async function getReconciliationExceptionsPage(filters: ReconciliationFilters): Promise<{
  migrationApplied: boolean;
  items: ReconciliationExceptionRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}> {
  const pool = getPool();
  const page = Math.max(1, Number(filters.page || 1) || 1);
  const pageSize = [10, 25, 50].includes(Number(filters.pageSize)) ? Number(filters.pageSize) : 25;

  if (!pool) {
    return { migrationApplied: false, items: [], total: 0, page, pageSize, totalPages: 1 };
  }

  const conditions: string[] = [];
  const params: unknown[] = [];

  if (filters.search?.trim()) {
    params.push(`%${filters.search.trim()}%`);
    const p = `$${params.length}`;
    conditions.push(`(
      e.id ILIKE ${p}
      OR e.order_id ILIKE ${p}
      OR COALESCE(o.order_number, '') ILIKE ${p}
      OR COALESCE(u.name, '') ILIKE ${p}
      OR COALESCE(u.email, '') ILIKE ${p}
      OR COALESCE(e.razorpay_payment_id, '') ILIKE ${p}
    )`);
  }
  if (filters.status?.trim()) {
    params.push(filters.status.trim());
    conditions.push(`e.status = $${params.length}`);
  }
  if (filters.exceptionType?.trim()) {
    params.push(filters.exceptionType.trim());
    conditions.push(`e.exception_type = $${params.length}`);
  }
  if (filters.dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(filters.dateFrom)) {
    params.push(`${filters.dateFrom}T00:00:00+05:30`);
    conditions.push(`e.created_at >= $${params.length}::timestamptz`);
  }
  if (filters.dateTo && /^\d{4}-\d{2}-\d{2}$/.test(filters.dateTo)) {
    params.push(`${filters.dateTo}T23:59:59.999+05:30`);
    conditions.push(`e.created_at <= $${params.length}::timestamptz`);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  try {
    const countRes = await pool.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total
       FROM public.payment_reconciliation_exceptions e
       LEFT JOIN public.orders o ON o.id = e.order_id
       LEFT JOIN public.users u ON u.id = o.user_id
       ${whereSql}`,
      params
    );
    const total = Number(countRes.rows[0]?.total || 0);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(page, totalPages);
    const offset = (safePage - 1) * pageSize;

    const rowsRes = await pool.query<{
      id: string;
      order_id: string;
      order_number: string | null;
      user_id: string | null;
      user_name: string | null;
      user_email: string | null;
      course_id: string | null;
      course_title: string | null;
      coupon_code: string | null;
      captured_amount: string;
      currency: string | null;
      razorpay_order_id: string | null;
      razorpay_payment_id: string | null;
      payment_status: string | null;
      reservation_status: string | null;
      enrollment_status: string | null;
      order_status: string | null;
      exception_type: string;
      status: string;
      details: string;
      resolved_by_admin: string | null;
      resolution_note: string | null;
      resolved_at: Date | null;
      created_at: Date;
      updated_at: Date;
    }>(
      `SELECT
         e.id, e.order_id, o.order_number, o.user_id, u.name AS user_name, u.email AS user_email,
         o.course_id, o.course_title, o.coupon_code,
         COALESCE(p.amount, o.total_amount, 0)::text AS captured_amount,
         o.currency, e.razorpay_order_id, e.razorpay_payment_id,
         p.status::text AS payment_status,
         cr.status AS reservation_status,
         enr.status::text AS enrollment_status,
         o.status::text AS order_status,
         e.exception_type, e.status, e.details,
         e.resolved_by_admin, e.resolution_note, e.resolved_at,
         e.created_at, e.updated_at
       FROM public.payment_reconciliation_exceptions e
       LEFT JOIN public.orders o ON o.id = e.order_id
       LEFT JOIN public.users u ON u.id = o.user_id
       LEFT JOIN LATERAL (
         SELECT amount, status FROM public.payments
         WHERE order_id = e.order_id
         ORDER BY captured_at DESC LIMIT 1
       ) p ON TRUE
       LEFT JOIN public.coupon_reservations cr ON cr.order_id = e.order_id
       LEFT JOIN public.enrollments enr ON enr.student_id = o.user_id AND enr.course_id = o.course_id
       ${whereSql}
       ORDER BY e.created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, pageSize, offset]
    );

    return {
      migrationApplied: true,
      items: rowsRes.rows.map((r) => ({
        id: r.id,
        orderId: r.order_id,
        orderNumber: r.order_number || r.order_id,
        studentId: r.user_id || '',
        studentName: r.user_name || 'Student',
        studentEmail: r.user_email || '',
        courseId: r.course_id || '',
        courseTitle: r.course_title || 'Course',
        couponCode: r.coupon_code,
        capturedAmount: Number(r.captured_amount || 0),
        currency: r.currency || 'INR',
        razorpayOrderId: r.razorpay_order_id,
        razorpayPaymentId: r.razorpay_payment_id,
        paymentStatus: r.payment_status,
        reservationStatus: r.reservation_status,
        enrollmentStatus: r.enrollment_status || 'not_enrolled',
        orderStatus: r.order_status || 'pending',
        exceptionType: r.exception_type,
        status: r.status,
        details: r.details,
        resolvedByAdmin: r.resolved_by_admin,
        resolutionNote: r.resolution_note,
        resolvedAt: r.resolved_at ? new Date(r.resolved_at).toISOString() : null,
        createdAt: new Date(r.created_at).toISOString(),
        updatedAt: new Date(r.updated_at).toISOString(),
      })),
      total,
      page: safePage,
      pageSize,
      totalPages,
    };
  } catch (err) {
    if (isMissingRelationOrColumn(err)) {
      return { migrationApplied: false, items: [], total: 0, page, pageSize, totalPages: 1 };
    }
    throw err;
  }
}

export async function getCouponReservationAnalytics(): Promise<{
  migrationApplied: boolean;
  policies: CouponPolicySummaryRow[];
  history: CouponReservationHistoryRow[];
}> {
  const pool = getPool();
  if (!pool) return { migrationApplied: false, policies: [], history: [] };

  try {
    const [polRes, histRes] = await Promise.all([
      pool.query<{
        id: string;
        code: string;
        is_active: boolean;
        usage_count: number;
        max_uses: number | null;
        max_uses_per_user: number | null;
        reservation_ttl_minutes: number;
        restore_on_full_refund: boolean;
        restore_on_partial_refund: boolean;
        active_holds: number;
        expired_cnt: number;
        released_cnt: number;
        restored_cnt: number;
      }>(`
        SELECT
          c.id, c.code, c.is_active, c.usage_count, c.max_uses,
          c.max_uses_per_user, c.reservation_ttl_minutes,
          c.restore_on_full_refund, c.restore_on_partial_refund,
          COUNT(cr.id) FILTER (WHERE cr.status = 'reserved' AND cr.expires_at > NOW())::int AS active_holds,
          COUNT(cr.id) FILTER (WHERE cr.status = 'expired')::int AS expired_cnt,
          COUNT(cr.id) FILTER (WHERE cr.status = 'released')::int AS released_cnt,
          COUNT(cr.id) FILTER (WHERE cr.status = 'restored')::int AS restored_cnt
        FROM public.coupons c
        LEFT JOIN public.coupon_reservations cr ON cr.coupon_id = c.id
        GROUP BY c.id
        ORDER BY c.code ASC
      `),
      pool.query<{
        id: string;
        coupon_code: string;
        order_id: string;
        order_number: string | null;
        student_name: string | null;
        student_email: string | null;
        discount_amount: string;
        status: string;
        expires_at: Date;
        consumed_at: Date | null;
        restored_at: Date | null;
        created_at: Date;
      }>(`
        SELECT
          cr.id, cr.coupon_code, cr.order_id, o.order_number,
          u.name AS student_name, u.email AS student_email,
          cr.discount_amount::text, cr.status,
          cr.expires_at, cr.consumed_at, cr.restored_at, cr.created_at
        FROM public.coupon_reservations cr
        LEFT JOIN public.orders o ON o.id = cr.order_id
        LEFT JOIN public.users u ON u.id = cr.user_id
        ORDER BY cr.created_at DESC
        LIMIT 50
      `),
    ]);

    return {
      migrationApplied: true,
      policies: polRes.rows.map((r) => {
        const committed = Number(r.usage_count || 0);
        const holds = Number(r.active_holds || 0);
        const available =
          r.max_uses !== null ? Math.max(0, Number(r.max_uses) - committed - holds) : null;
        return {
          id: r.id,
          code: r.code,
          isActive: r.is_active,
          usageCount: committed,
          maxUses: r.max_uses,
          maxUsesPerUser: r.max_uses_per_user,
          reservationTtlMinutes: Number(r.reservation_ttl_minutes || 20),
          restoreOnFullRefund: r.restore_on_full_refund !== false,
          restoreOnPartialRefund: Boolean(r.restore_on_partial_refund),
          activeReservations: holds,
          expiredReservations: Number(r.expired_cnt || 0),
          releasedReservations: Number(r.released_cnt || 0),
          restoredRedemptions: Number(r.restored_cnt || 0),
          availableCapacity: available,
        };
      }),
      history: histRes.rows.map((h) => ({
        id: h.id,
        couponCode: h.coupon_code,
        orderId: h.order_id,
        orderNumber: h.order_number || h.order_id,
        studentName: h.student_name || 'Student',
        studentEmail: h.student_email || '',
        discountAmount: Number(h.discount_amount || 0),
        status: h.status,
        expiresAt: new Date(h.expires_at).toISOString(),
        consumedAt: h.consumed_at ? new Date(h.consumed_at).toISOString() : null,
        restoredAt: h.restored_at ? new Date(h.restored_at).toISOString() : null,
        createdAt: new Date(h.created_at).toISOString(),
      })),
    };
  } catch (err) {
    if (isMissingRelationOrColumn(err)) {
      return { migrationApplied: false, policies: [], history: [] };
    }
    throw err;
  }
}
