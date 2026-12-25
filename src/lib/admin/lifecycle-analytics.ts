import { getPool } from '@/lib/db/postgres';

export type LifecyclePurchaseStage =
  | 'newly_registered'
  | 'registered_never_purchased'
  | 'checkout_initiated'
  | 'payment_failed'
  | 'payment_pending'
  | 'successfully_purchased'
  | 'enrolled'
  | 'suspended';

export interface AcquisitionMetrics {
  totalRegisteredStudents: number;
  newToday: number;
  newLast7Days: number;
  newLast30Days: number;
  registeredNeverPurchased: number;
  checkoutInitiatedNotCompleted: number;
  firstTimePurchasers: number;
}

export interface PaymentMonitoringMetrics {
  pendingPayments: number;
  failedPaymentAttempts: number;
  capturedPayments: number;
  refundedPayments: number;
  openSupportRequests: number;
}

export interface LifecycleStudentSummary {
  id: string;
  name: string;
  email: string;
  registeredAt: string;
  stage: LifecyclePurchaseStage;
  ordersCount: number;
  capturedPaymentsCount: number;
  failedAttemptsCount: number;
  activeEnrollmentsCount: number;
}

export interface LifecycleOverviewPayload {
  acquisition: AcquisitionMetrics;
  payments: PaymentMonitoringMetrics;
  students: LifecycleStudentSummary[];
  courses: Array<{ id: string; title: string }>;
}

export interface LifecycleFilterParams {
  datePreset?: 'all' | 'today' | '7d' | '30d' | 'custom';
  fromDate?: string;
  toDate?: string;
  courseId?: string;
  paymentStatus?: string;
  registrationStatus?: string;
}

export function derivePurchaseStage(input: {
  createdAt: Date | string;
  ordersCount: number;
  completedOrdersCount: number;
  pendingOrdersCount: number;
  failedAttemptsCount: number;
  pendingAttemptsCount: number;
  activeEnrollmentsCount: number;
  suspendedEnrollmentsCount: number;
}): LifecyclePurchaseStage {
  if (input.suspendedEnrollmentsCount > 0 && input.activeEnrollmentsCount === 0) {
    return 'suspended';
  }
  if (input.activeEnrollmentsCount > 0) {
    return 'enrolled';
  }
  if (input.completedOrdersCount > 0) {
    return 'successfully_purchased';
  }
  if (input.pendingAttemptsCount > 0) {
    return 'payment_pending';
  }
  if (input.failedAttemptsCount > 0) {
    return 'payment_failed';
  }
  if (input.pendingOrdersCount > 0 || input.ordersCount > 0) {
    return 'checkout_initiated';
  }
  const ageMs = Date.now() - new Date(input.createdAt).getTime();
  if (ageMs <= 48 * 60 * 60 * 1000) {
    return 'newly_registered';
  }
  return 'registered_never_purchased';
}

export async function getAcquisitionAndPaymentOverview(
  filters: LifecycleFilterParams = {}
): Promise<LifecycleOverviewPayload> {
  const pool = getPool();
  if (!pool) {
    throw new Error('PostgreSQL connection pool is not configured.');
  }

  let rangeStart: string | null = null;
  let rangeEnd: string | null = null;
  const now = new Date();
  if (filters.datePreset === 'today') {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    rangeStart = start.toISOString();
  } else if (filters.datePreset === '7d') {
    rangeStart = new Date(now.getTime() - 7 * 86400000).toISOString();
  } else if (filters.datePreset === '30d') {
    rangeStart = new Date(now.getTime() - 30 * 86400000).toISOString();
  } else if (filters.datePreset === 'custom') {
    if (filters.fromDate && !Number.isNaN(Date.parse(filters.fromDate))) {
      rangeStart = new Date(filters.fromDate).toISOString();
    }
    if (filters.toDate && !Number.isNaN(Date.parse(filters.toDate))) {
      const end = new Date(filters.toDate);
      end.setHours(23, 59, 59, 999);
      rangeEnd = end.toISOString();
    }
  }

  const [acqRes, payRes, attFailRes, supRes, studentsRes, coursesRes] = await Promise.all([
    pool.query<{
      total_students: number;
      new_today: number;
      new_7d: number;
      new_30d: number;
      never_purchased: number;
      checkout_incomplete: number;
      first_time_purchasers: number;
    }>(`
      WITH student_orders AS (
        SELECT
          u.id,
          u.created_at,
          COUNT(DISTINCT o.id) AS total_orders,
          COUNT(DISTINCT o.id) FILTER (WHERE o.status = 'completed') AS completed_orders,
          COUNT(DISTINCT o.id) FILTER (WHERE o.status = 'pending') AS pending_orders
        FROM public.users u
        LEFT JOIN public.orders o ON o.user_id = u.id
        WHERE u.role = 'student'
        GROUP BY u.id, u.created_at
      )
      SELECT
        COUNT(*)::int AS total_students,
        COUNT(*) FILTER (WHERE created_at >= DATE_TRUNC('day', NOW()))::int AS new_today,
        COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '7 days')::int AS new_7d,
        COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '30 days')::int AS new_30d,
        COUNT(*) FILTER (WHERE total_orders = 0)::int AS never_purchased,
        COUNT(*) FILTER (WHERE pending_orders > 0 AND completed_orders = 0)::int AS checkout_incomplete,
        COUNT(*) FILTER (WHERE completed_orders > 0)::int AS first_time_purchasers
      FROM student_orders
    `),
    pool.query<{
      pending_orders: number;
      captured_payments: number;
      refunded_payments: number;
    }>(
      `SELECT
         (SELECT COUNT(*)::int FROM public.orders o
          WHERE o.status = 'pending'
            AND ($1::timestamptz IS NULL OR o.created_at >= $1)
            AND ($2::timestamptz IS NULL OR o.created_at <= $2)
            AND ($3::varchar IS NULL OR o.course_id = $3)) AS pending_orders,
         (SELECT COUNT(*)::int FROM public.payments p
          JOIN public.orders o ON o.id = p.order_id
          WHERE p.status = 'captured'
            AND ($1::timestamptz IS NULL OR p.captured_at >= $1)
            AND ($2::timestamptz IS NULL OR p.captured_at <= $2)
            AND ($3::varchar IS NULL OR o.course_id = $3)) AS captured_payments,
         (SELECT COUNT(*)::int FROM public.payments p
          JOIN public.orders o ON o.id = p.order_id
          WHERE p.status = 'refunded'
            AND ($1::timestamptz IS NULL OR p.captured_at >= $1)
            AND ($2::timestamptz IS NULL OR p.captured_at <= $2)
            AND ($3::varchar IS NULL OR o.course_id = $3)) AS refunded_payments`,
      [rangeStart, rangeEnd, filters.courseId || null]
    ),
    pool.query<{ failed_attempts: number }>(
      `SELECT COUNT(*)::int AS failed_attempts
       FROM public.payment_attempts pa
       JOIN public.orders o ON o.id = pa.order_id
       WHERE pa.status = 'failed'
         AND ($1::timestamptz IS NULL OR pa.updated_at >= $1)
         AND ($2::timestamptz IS NULL OR pa.updated_at <= $2)
         AND ($3::varchar IS NULL OR o.course_id = $3)`,
      [rangeStart, rangeEnd, filters.courseId || null]
    ).catch(() => ({ rows: [{ failed_attempts: 0 }] })),
    pool.query<{ open_support: number }>(
      `SELECT COUNT(*)::int AS open_support
       FROM public.payment_support_requests
       WHERE status IN ('submitted', 'under_review')`
    ).catch(() => ({ rows: [{ open_support: 0 }] })),
    pool.query<{
      id: string;
      name: string;
      email: string;
      created_at: Date;
      orders_count: number;
      completed_orders: number;
      pending_orders: number;
      captured_payments: number;
      active_enrollments: number;
      suspended_enrollments: number;
    }>(
      `SELECT
         u.id,
         u.name,
         u.email,
         u.created_at,
         COUNT(DISTINCT o.id)::int AS orders_count,
         COUNT(DISTINCT o.id) FILTER (WHERE o.status = 'completed')::int AS completed_orders,
         COUNT(DISTINCT o.id) FILTER (WHERE o.status = 'pending')::int AS pending_orders,
         COUNT(DISTINCT p.id) FILTER (WHERE p.status = 'captured')::int AS captured_payments,
         COUNT(DISTINCT e.id) FILTER (WHERE e.status IN ('active', 'completed'))::int AS active_enrollments,
         COUNT(DISTINCT e.id) FILTER (WHERE e.status IN ('suspended', 'expired'))::int AS suspended_enrollments
       FROM public.users u
       LEFT JOIN public.orders o ON o.user_id = u.id
       LEFT JOIN public.payments p ON p.order_id = o.id
       LEFT JOIN public.enrollments e ON e.student_id = u.id
       WHERE u.role = 'student'
         AND ($1::timestamptz IS NULL OR u.created_at >= $1)
         AND ($2::timestamptz IS NULL OR u.created_at <= $2)
         AND ($3::varchar IS NULL OR o.course_id = $3 OR e.course_id = $3)
       GROUP BY u.id, u.name, u.email, u.created_at
       ORDER BY u.created_at DESC
       LIMIT 60`,
      [rangeStart, rangeEnd, filters.courseId || null]
    ),
    pool.query<{ id: string; title: string }>(
      `SELECT id, title FROM public.courses ORDER BY display_order ASC, title ASC`
    ),
  ]);

  // Fetch per-student attempt failure/pending counts safely (42P01 resilient)
  const attemptsByUser = new Map<string, { failed: number; pending: number }>();
  try {
    const attRows = await pool.query<{ user_id: string; failed_cnt: number; pending_cnt: number }>(
      `SELECT user_id,
              COUNT(*) FILTER (WHERE status = 'failed')::int AS failed_cnt,
              COUNT(*) FILTER (WHERE status IN ('pending', 'authorized'))::int AS pending_cnt
       FROM public.payment_attempts
       GROUP BY user_id`
    );
    for (const r of attRows.rows) {
      attemptsByUser.set(r.user_id, { failed: r.failed_cnt, pending: r.pending_cnt });
    }
  } catch {
    // payment_attempts optional fallback
  }

  let mappedStudents: LifecycleStudentSummary[] = studentsRes.rows.map((s) => {
    const att = attemptsByUser.get(s.id) || { failed: 0, pending: 0 };
    const stage = derivePurchaseStage({
      createdAt: s.created_at,
      ordersCount: s.orders_count,
      completedOrdersCount: s.completed_orders,
      pendingOrdersCount: s.pending_orders,
      failedAttemptsCount: att.failed,
      pendingAttemptsCount: att.pending,
      activeEnrollmentsCount: s.active_enrollments,
      suspendedEnrollmentsCount: s.suspended_enrollments,
    });
    return {
      id: s.id,
      name: s.name,
      email: s.email,
      registeredAt: new Date(s.created_at).toISOString(),
      stage,
      ordersCount: s.orders_count,
      capturedPaymentsCount: s.captured_payments,
      failedAttemptsCount: att.failed,
      activeEnrollmentsCount: s.active_enrollments,
    };
  });

  if (filters.registrationStatus && filters.registrationStatus !== 'all') {
    mappedStudents = mappedStudents.filter((s) => s.stage === filters.registrationStatus);
  }
  if (filters.paymentStatus && filters.paymentStatus !== 'all') {
    if (filters.paymentStatus === 'captured') {
      mappedStudents = mappedStudents.filter((s) => s.capturedPaymentsCount > 0);
    } else if (filters.paymentStatus === 'failed') {
      mappedStudents = mappedStudents.filter((s) => s.failedAttemptsCount > 0);
    } else if (filters.paymentStatus === 'pending') {
      mappedStudents = mappedStudents.filter(
        (s) => s.stage === 'payment_pending' || s.stage === 'checkout_initiated'
      );
    } else if (filters.paymentStatus === 'none') {
      mappedStudents = mappedStudents.filter((s) => s.ordersCount === 0);
    }
  }

  const acq = acqRes.rows[0];
  const pay = payRes.rows[0];

  return {
    acquisition: {
      totalRegisteredStudents: Number(acq?.total_students || 0),
      newToday: Number(acq?.new_today || 0),
      newLast7Days: Number(acq?.new_7d || 0),
      newLast30Days: Number(acq?.new_30d || 0),
      registeredNeverPurchased: Number(acq?.never_purchased || 0),
      checkoutInitiatedNotCompleted: Number(acq?.checkout_incomplete || 0),
      firstTimePurchasers: Number(acq?.first_time_purchasers || 0),
    },
    payments: {
      pendingPayments: Number(pay?.pending_orders || 0),
      failedPaymentAttempts: Number(attFailRes.rows[0]?.failed_attempts || 0),
      capturedPayments: Number(pay?.captured_payments || 0),
      refundedPayments: Number(pay?.refunded_payments || 0),
      openSupportRequests: Number(supRes.rows[0]?.open_support || 0),
    },
    students: mappedStudents,
    courses: coursesRes.rows,
  };
}
