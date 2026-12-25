import { getPool } from '@/lib/db/postgres';
import {
  derivePurchaseStage,
  type LifecyclePurchaseStage,
} from '@/lib/admin/lifecycle-analytics';

function requirePool() {
  const pool = getPool();
  if (!pool) {
    throw new Error('PostgreSQL connection pool is not configured.');
  }
  return pool;
}

export type StudentSegmentFilter =
  | 'all'
  | 'active'
  | 'inactive'
  | 'at_risk'
  | 'completed'
  | 'recent';

export type StudentSortField = 'created_at' | 'name' | 'last_activity' | 'progress';

export interface StudentKpiSummary {
  totalStudents: number;
  activeStudents: number;
  inactiveStudents: number;
  atRiskStudents: number;
  completedStudents: number;
  recentStudents: number;
}

export interface StudentDirectoryRow {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  city: string | null;
  country: string | null;
  isActive: boolean;
  createdAt: string;
  activeEnrollments: number;
  totalEnrollments: number;
  avgProgress: number;
  completedCourses: number;
  lastActivityAt: string | null;
  segment: 'active' | 'at_risk' | 'completed' | 'inactive';
}

export interface StudentDirectoryParams {
  search?: string;
  status?: StudentSegmentFilter;
  courseId?: string;
  sort?: StudentSortField;
  page?: number;
  pageSize?: number;
}

export async function getStudentDirectoryData(params: StudentDirectoryParams = {}): Promise<{
  kpis: StudentKpiSummary;
  students: StudentDirectoryRow[];
  totalFiltered: number;
  page: number;
  pageSize: number;
  totalPages: number;
  courses: Array<{ id: string; title: string }>;
}> {
  const pool = requirePool();
  const pageSize = Math.min(50, Math.max(5, Number(params.pageSize || 15)));
  const requestedPage = Math.max(1, Number(params.page || 1));

  const [studentsRes, coursesRes] = await Promise.all([
    pool.query<{
      id: string;
      name: string;
      email: string;
      phone: string | null;
      city: string | null;
      country: string | null;
      is_active: boolean;
      created_at: Date;
      active_enrollments: string;
      total_enrollments: string;
      avg_progress: string;
      completed_courses: string;
      last_activity_at: Date | null;
      enrolled_course_ids: string[] | null;
    }>(`
      SELECT
        u.id,
        u.name,
        u.email,
        COALESCE(u.phone, sp.phone) AS phone,
        sp.city,
        sp.country,
        u.is_active,
        u.created_at,
        COUNT(DISTINCT e.id) FILTER (WHERE e.status = 'active')::text AS active_enrollments,
        COUNT(DISTINCT e.id)::text AS total_enrollments,
        COALESCE(ROUND(AVG(cp.progress_percentage)), 0)::text AS avg_progress,
        COUNT(DISTINCT cp.id) FILTER (WHERE cp.is_completed = true OR cp.progress_percentage >= 100)::text AS completed_courses,
        GREATEST(
          MAX(lp.last_watched_at),
          MAX(cp.updated_at),
          MAX(e.last_accessed_at)
        ) AS last_activity_at,
        ARRAY_REMOVE(ARRAY_AGG(DISTINCT e.course_id), NULL) AS enrolled_course_ids
      FROM public.users u
      LEFT JOIN public.student_profiles sp ON sp.user_id = u.id
      LEFT JOIN public.enrollments e ON e.student_id = u.id
      LEFT JOIN public.course_progress cp ON cp.student_id = u.id
      LEFT JOIN public.lesson_progress lp ON lp.student_id = u.id
      WHERE u.role = 'student'
      GROUP BY u.id, sp.phone, sp.city, sp.country
    `),
    pool.query<{ id: string; title: string }>(
      'SELECT id, title FROM public.courses ORDER BY title ASC'
    ),
  ]);

  const now = Date.now();
  const fourteenDaysMs = 14 * 24 * 60 * 60 * 1000;
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;

  const allMapped = studentsRes.rows.map((r) => {
    const activeEnr = Number(r.active_enrollments || 0);
    const totalEnr = Number(r.total_enrollments || 0);
    const avgProgress = Number(r.avg_progress || 0);
    const completedCourses = Number(r.completed_courses || 0);
    const createdMs = new Date(r.created_at).getTime();
    const lastActMs = r.last_activity_at ? new Date(r.last_activity_at).getTime() : null;

    const isCompleted = completedCourses > 0;
    const isAtRisk =
      r.is_active &&
      activeEnr > 0 &&
      avgProgress < 100 &&
      ((lastActMs !== null && now - lastActMs > fourteenDaysMs) ||
        (lastActMs === null && now - createdMs > sevenDaysMs));

    const isActive = r.is_active && activeEnr > 0 && !isAtRisk;
    const segment: StudentDirectoryRow['segment'] = isCompleted
      ? 'completed'
      : isAtRisk
      ? 'at_risk'
      : isActive
      ? 'active'
      : 'inactive';

    return {
      id: r.id,
      name: r.name,
      email: r.email,
      phone: r.phone,
      city: r.city,
      country: r.country,
      isActive: Boolean(r.is_active),
      createdAt: new Date(r.created_at).toISOString(),
      activeEnrollments: activeEnr,
      totalEnrollments: totalEnr,
      avgProgress,
      completedCourses,
      lastActivityAt: r.last_activity_at ? new Date(r.last_activity_at).toISOString() : null,
      segment,
      enrolledCourseIds: r.enrolled_course_ids || [],
      isRecent: now - createdMs <= thirtyDaysMs,
    };
  });

  const kpis: StudentKpiSummary = {
    totalStudents: allMapped.length,
    activeStudents: allMapped.filter((s) => s.isActive && s.activeEnrollments > 0).length,
    inactiveStudents: allMapped.filter((s) => !s.isActive || s.activeEnrollments === 0).length,
    atRiskStudents: allMapped.filter((s) => s.segment === 'at_risk').length,
    completedStudents: allMapped.filter((s) => s.completedCourses > 0).length,
    recentStudents: allMapped.filter((s) => s.isRecent).length,
  };

  const q = (params.search || '').trim().toLowerCase();
  const statusFilter = params.status || 'all';
  const courseFilter = params.courseId || '';

  let filtered = allMapped.filter((s) => {
    if (q) {
      const hay = `${s.name} ${s.email} ${s.phone || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (courseFilter && !s.enrolledCourseIds.includes(courseFilter)) {
      return false;
    }
    if (statusFilter === 'active' && !(s.isActive && s.activeEnrollments > 0)) return false;
    if (statusFilter === 'inactive' && s.isActive && s.activeEnrollments > 0) return false;
    if (statusFilter === 'at_risk' && s.segment !== 'at_risk') return false;
    if (statusFilter === 'completed' && s.completedCourses === 0) return false;
    if (statusFilter === 'recent' && !s.isRecent) return false;
    return true;
  });

  const sortField = params.sort || 'created_at';
  filtered = [...filtered].sort((a, b) => {
    if (sortField === 'name') return a.name.localeCompare(b.name);
    if (sortField === 'progress') return b.avgProgress - a.avgProgress;
    if (sortField === 'last_activity') {
      const ta = a.lastActivityAt ? new Date(a.lastActivityAt).getTime() : 0;
      const tb = b.lastActivityAt ? new Date(b.lastActivityAt).getTime() : 0;
      return tb - ta;
    }
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });

  const totalFiltered = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize));
  const page = Math.min(requestedPage, totalPages);
  const start = (page - 1) * pageSize;
  const paged = filtered.slice(start, start + pageSize).map((item) => ({
    id: item.id,
    name: item.name,
    email: item.email,
    phone: item.phone,
    city: item.city,
    country: item.country,
    isActive: item.isActive,
    createdAt: item.createdAt,
    activeEnrollments: item.activeEnrollments,
    totalEnrollments: item.totalEnrollments,
    avgProgress: item.avgProgress,
    completedCourses: item.completedCourses,
    lastActivityAt: item.lastActivityAt,
    segment: item.segment,
  }));

  return {
    kpis,
    students: paged,
    totalFiltered,
    page,
    pageSize,
    totalPages,
    courses: coursesRes.rows,
  };
}

export interface StudentNoteRecord {
  id: string;
  noteContent: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export async function getStudent360Profile(studentId: string) {
  const pool = requirePool();

  const userRes = await pool.query<{
    id: string;
    name: string;
    email: string;
    phone: string | null;
    role: string;
    is_active: boolean;
    created_at: Date;
    updated_at: Date;
    education_level: string | null;
    learning_goal: string | null;
    city: string | null;
    country: string | null;
  }>(
    `SELECT
       u.id, u.name, u.email, COALESCE(u.phone, sp.phone) AS phone, u.role, u.is_active,
       u.created_at, u.updated_at, sp.education_level, sp.learning_goal, sp.city, sp.country
     FROM public.users u
     LEFT JOIN public.student_profiles sp ON sp.user_id = u.id
     WHERE u.id = $1 AND u.role = 'student'
     LIMIT 1`,
    [studentId]
  );

  if (userRes.rows.length === 0) return null;
  const student = userRes.rows[0];

  const [enrollmentsRes, progressRes, lessonActRes, ordersRes, certsRes, auditRes, coursesRes] =
    await Promise.all([
      pool.query<{
        id: string;
        course_id: string;
        course_title: string;
        delivery_type: string;
        source: string;
        status: string;
        enrolled_at: Date;
        expires_at: Date | null;
        completion_percentage: number;
      }>(
        `SELECT e.id, e.course_id, c.title AS course_title, e.delivery_type::text, e.source, e.status::text,
                e.enrolled_at, e.expires_at, e.completion_percentage
         FROM public.enrollments e
         JOIN public.courses c ON c.id = e.course_id
         WHERE e.student_id = $1
         ORDER BY e.enrolled_at DESC`,
        [studentId]
      ),
      pool.query<{
        id: string;
        course_id: string;
        course_title: string;
        completed_lessons_count: number;
        total_lessons_count: number;
        progress_percentage: number;
        is_completed: boolean;
        updated_at: Date;
      }>(
        `SELECT cp.id, cp.course_id, c.title AS course_title, cp.completed_lessons_count,
                cp.total_lessons_count, cp.progress_percentage, cp.is_completed, cp.updated_at
         FROM public.course_progress cp
         JOIN public.courses c ON c.id = cp.course_id
         WHERE cp.student_id = $1
         ORDER BY cp.updated_at DESC`,
        [studentId]
      ),
      pool.query<{
        id: string;
        lesson_title: string;
        course_title: string;
        is_completed: boolean;
        video_progress_seconds: string;
        last_watched_at: Date | null;
      }>(
        `SELECT lp.id, l.title AS lesson_title, c.title AS course_title, lp.is_completed,
                lp.video_progress_seconds::text, lp.last_watched_at
         FROM public.lesson_progress lp
         JOIN public.lessons l ON l.id = lp.lesson_id
         JOIN public.courses c ON c.id = lp.course_id
         WHERE lp.student_id = $1
         ORDER BY lp.last_watched_at DESC NULLS LAST
         LIMIT 30`,
        [studentId]
      ),
      pool.query<{
        id: string;
        order_number: string;
        course_title: string;
        total_amount: string;
        status: string;
        razorpay_payment_id: string | null;
        payment_status: string | null;
        created_at: Date;
      }>(
        `SELECT o.id, o.order_number, o.course_title, o.total_amount::text, o.status::text,
                p.razorpay_payment_id, p.status::text AS payment_status, o.created_at
         FROM public.orders o
         LEFT JOIN public.payments p ON p.order_id = o.id
         WHERE o.user_id = $1
         ORDER BY o.created_at DESC`,
        [studentId]
      ),
      pool.query<{
        id: string;
        certificate_number: string;
        verification_code: string;
        course_title: string;
        status: string;
        issued_at: Date;
      }>(
        `SELECT id, certificate_number, verification_code, course_title, status, issued_at
         FROM public.certificates
         WHERE student_id = $1
         ORDER BY issued_at DESC`,
        [studentId]
      ),
      pool.query<{
        id: string;
        action: string;
        entity_type: string;
        entity_id: string;
        metadata: Record<string, unknown> | null;
        timestamp: Date;
      }>(
        `SELECT id, action, entity_type, entity_id, metadata, timestamp
         FROM public.audit_logs
         WHERE user_id = $1 OR entity_id = $1 OR metadata->>'studentId' = $1
         ORDER BY timestamp DESC
         LIMIT 50`,
        [studentId]
      ),
      pool.query<{ id: string; title: string }>('SELECT id, title FROM public.courses ORDER BY title ASC'),
    ]);

  let notesPendingMigration = false;
  let notes: StudentNoteRecord[] = [];
  try {
    const notesRes = await pool.query<{
      id: string;
      note_content: string;
      created_by_name: string | null;
      created_at: Date;
      updated_at: Date;
    }>(
      `SELECT sn.id, sn.note_content, u.name AS created_by_name, sn.created_at, sn.updated_at
       FROM public.student_notes sn
       LEFT JOIN public.users u ON u.id = sn.created_by
       WHERE sn.student_id = $1
       ORDER BY sn.created_at DESC`,
      [studentId]
    );
    notes = notesRes.rows.map((n) => ({
      id: n.id,
      noteContent: n.note_content,
      createdByName: n.created_by_name || 'Administrator',
      createdAt: new Date(n.created_at).toISOString(),
      updatedAt: new Date(n.updated_at).toISOString(),
    }));
  } catch (err: unknown) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
    if (code === '42P01') {
      notesPendingMigration = true;
    } else {
      throw err;
    }
  }

  let paymentAttempts: Array<{
    id: string;
    orderNumber: string;
    attemptNumber: number;
    status: string;
    razorpayOrderId: string | null;
    razorpayPaymentId: string | null;
    errorCode: string | null;
    errorDescription: string | null;
    createdAt: string;
  }> = [];
  try {
    const attRes = await pool.query<{
      id: string;
      order_number: string;
      attempt_number: number;
      status: string;
      razorpay_order_id: string | null;
      razorpay_payment_id: string | null;
      error_code: string | null;
      error_description: string | null;
      created_at: Date;
    }>(
      `SELECT pa.id, o.order_number, pa.attempt_number, pa.status, pa.razorpay_order_id,
              pa.razorpay_payment_id, pa.error_code, pa.error_description, pa.created_at
       FROM public.payment_attempts pa
       JOIN public.orders o ON o.id = pa.order_id
       WHERE pa.user_id = $1
       ORDER BY pa.created_at DESC
       LIMIT 30`,
      [studentId]
    );
    paymentAttempts = attRes.rows.map((a) => ({
      id: a.id,
      orderNumber: a.order_number,
      attemptNumber: a.attempt_number,
      status: a.status,
      razorpayOrderId: a.razorpay_order_id,
      razorpayPaymentId: a.razorpay_payment_id,
      errorCode: a.error_code,
      errorDescription: a.error_description,
      createdAt: new Date(a.created_at).toISOString(),
    }));
  } catch (err: unknown) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
    if (code !== '42P01') throw err;
  }

  let supportRequests: Array<{
    id: string;
    referenceCode: string;
    orderNumber: string;
    category: string;
    status: string;
    createdAt: string;
  }> = [];
  try {
    const supRes = await pool.query<{
      id: string;
      reference_code: string;
      order_number: string;
      category: string;
      status: string;
      created_at: Date;
    }>(
      `SELECT sr.id, sr.reference_code, o.order_number, sr.category, sr.status, sr.created_at
       FROM public.payment_support_requests sr
       JOIN public.orders o ON o.id = sr.order_id
       WHERE sr.user_id = $1
       ORDER BY sr.created_at DESC
       LIMIT 20`,
      [studentId]
    );
    supportRequests = supRes.rows.map((s) => ({
      id: s.id,
      referenceCode: s.reference_code,
      orderNumber: s.order_number,
      category: s.category,
      status: s.status,
      createdAt: new Date(s.created_at).toISOString(),
    }));
  } catch (err: unknown) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
    if (code !== '42P01') throw err;
  }

  const purchaseStage: LifecyclePurchaseStage = derivePurchaseStage({
    createdAt: student.created_at,
    ordersCount: ordersRes.rows.length,
    completedOrdersCount: ordersRes.rows.filter((o) => o.status === 'completed').length,
    pendingOrdersCount: ordersRes.rows.filter((o) => o.status === 'pending').length,
    failedAttemptsCount: paymentAttempts.filter((a) => a.status === 'failed').length,
    pendingAttemptsCount: paymentAttempts.filter(
      (a) => a.status === 'pending' || a.status === 'authorized'
    ).length,
    activeEnrollmentsCount: enrollmentsRes.rows.filter(
      (e) => e.status === 'active' || e.status === 'completed'
    ).length,
    suspendedEnrollmentsCount: enrollmentsRes.rows.filter(
      (e) => e.status === 'suspended' || e.status === 'expired'
    ).length,
  });

  return {
    student: {
      id: student.id,
      name: student.name,
      email: student.email,
      phone: student.phone,
      isActive: Boolean(student.is_active),
      createdAt: new Date(student.created_at).toISOString(),
      updatedAt: new Date(student.updated_at).toISOString(),
      educationLevel: student.education_level,
      learningGoal: student.learning_goal,
      city: student.city,
      country: student.country,
    },
    purchaseStage,
    paymentAttempts,
    supportRequests,
    enrollments: enrollmentsRes.rows.map((e) => ({
      id: e.id,
      courseId: e.course_id,
      courseTitle: e.course_title,
      deliveryType: e.delivery_type,
      source: e.source,
      status: e.status,
      enrolledAt: new Date(e.enrolled_at).toISOString(),
      expiresAt: e.expires_at ? new Date(e.expires_at).toISOString() : null,
      completionPercentage: Number(e.completion_percentage || 0),
    })),
    courseProgress: progressRes.rows.map((p) => ({
      id: p.id,
      courseId: p.course_id,
      courseTitle: p.course_title,
      completedLessonsCount: Number(p.completed_lessons_count || 0),
      totalLessonsCount: Number(p.total_lessons_count || 0),
      progressPercentage: Number(p.progress_percentage || 0),
      isCompleted: Boolean(p.is_completed),
      updatedAt: new Date(p.updated_at).toISOString(),
    })),
    lessonActivity: lessonActRes.rows.map((l) => ({
      id: l.id,
      lessonTitle: l.lesson_title,
      courseTitle: l.course_title,
      isCompleted: Boolean(l.is_completed),
      videoProgressSeconds: Number(l.video_progress_seconds || 0),
      lastWatchedAt: l.last_watched_at ? new Date(l.last_watched_at).toISOString() : null,
    })),
    orders: ordersRes.rows.map((o) => ({
      id: o.id,
      orderNumber: o.order_number,
      courseTitle: o.course_title,
      totalAmount: Number(o.total_amount || 0),
      status: o.status,
      razorpayPaymentId: o.razorpay_payment_id,
      paymentStatus: o.payment_status,
      createdAt: new Date(o.created_at).toISOString(),
    })),
    certificates: certsRes.rows.map((c) => ({
      id: c.id,
      certificateNumber: c.certificate_number,
      verificationCode: c.verification_code,
      courseTitle: c.course_title,
      status: c.status,
      issuedAt: new Date(c.issued_at).toISOString(),
    })),
    auditLogs: auditRes.rows.map((a) => ({
      id: a.id,
      action: a.action,
      entityType: a.entity_type,
      entityId: a.entity_id,
      metadata: a.metadata,
      timestamp: new Date(a.timestamp).toISOString(),
    })),
    notes,
    notesPendingMigration,
    courses: coursesRes.rows,
  };
}
