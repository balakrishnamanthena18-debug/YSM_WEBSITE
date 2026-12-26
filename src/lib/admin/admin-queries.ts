import { getPool } from '@/lib/db/postgres';

function requirePool() {
  const pool = getPool();
  if (!pool) {
    throw new Error('PostgreSQL connection pool is not configured.');
  }
  return pool;
}

export interface CategorySummaryRow {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  displayOrder: number;
  isActive: boolean;
  totalCourses: number;
  publishedCourses: number;
}

export async function getAdminCategoriesSummary(): Promise<CategorySummaryRow[]> {
  const pool = requirePool();
  const res = await pool.query<{
    id: string;
    slug: string;
    name: string;
    description: string | null;
    display_order: number;
    is_active: boolean;
    total_courses: string;
    published_courses: string;
  }>(`
    SELECT
      cc.id,
      cc.slug,
      cc.name,
      cc.description,
      cc.display_order,
      cc.is_active,
      COUNT(c.id)::text AS total_courses,
      COUNT(c.id) FILTER (WHERE c.status = 'published')::text AS published_courses
    FROM public.course_categories cc
    LEFT JOIN public.courses c ON c.category_id = cc.id
    GROUP BY cc.id
    ORDER BY cc.display_order ASC, cc.name ASC
  `);

  return res.rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    name: r.name,
    description: r.description,
    displayOrder: Number(r.display_order),
    isActive: Boolean(r.is_active),
    totalCourses: Number(r.total_courses),
    publishedCourses: Number(r.published_courses),
  }));
}

export interface AdminEnrollmentRow {
  id: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  courseId: string;
  courseTitle: string;
  deliveryType: string;
  batchId: string | null;
  batchCode: string | null;
  batchTitle: string | null;
  source: string;
  status: string;
  completionPercentage: number;
  enrolledAt: string;
}

export async function getAdminEnrollmentsList(): Promise<AdminEnrollmentRow[]> {
  const pool = requirePool();
  const res = await pool.query<{
    id: string;
    student_id: string;
    student_name: string;
    student_email: string;
    course_id: string;
    course_title: string;
    delivery_type: string;
    batch_id: string | null;
    batch_code: string | null;
    batch_title: string | null;
    source: string;
    status: string;
    completion_percentage: number;
    enrolled_at: Date;
  }>(`
    SELECT
      e.id,
      e.student_id,
      u.name AS student_name,
      u.email AS student_email,
      e.course_id,
      c.title AS course_title,
      e.delivery_type::text,
      e.batch_id,
      b.batch_code,
      b.title AS batch_title,
      e.source,
      e.status::text,
      e.completion_percentage,
      e.enrolled_at
    FROM public.enrollments e
    JOIN public.users u ON u.id = e.student_id
    JOIN public.courses c ON c.id = e.course_id
    LEFT JOIN public.live_batches b ON b.id = e.batch_id
    ORDER BY e.enrolled_at DESC
    LIMIT 200
  `);

  return res.rows.map((r) => ({
    id: r.id,
    studentId: r.student_id,
    studentName: r.student_name,
    studentEmail: r.student_email,
    courseId: r.course_id,
    courseTitle: r.course_title,
    deliveryType: r.delivery_type,
    batchId: r.batch_id,
    batchCode: r.batch_code,
    batchTitle: r.batch_title,
    source: r.source,
    status: r.status,
    completionPercentage: Number(r.completion_percentage || 0),
    enrolledAt: new Date(r.enrolled_at).toISOString(),
  }));
}

export interface AdminPaymentRow {
  id: string;
  orderId: string;
  orderNumber: string;
  studentName: string;
  studentEmail: string;
  razorpayPaymentId: string | null;
  razorpayOrderId: string | null;
  amount: number;
  currency: string;
  status: string;
  method: string | null;
  capturedAt: string | null;
}

export async function getAdminPaymentsList(): Promise<AdminPaymentRow[]> {
  const pool = requirePool();
  const res = await pool.query<{
    id: string;
    order_id: string;
    order_number: string;
    student_name: string;
    student_email: string;
    razorpay_payment_id: string | null;
    razorpay_order_id: string | null;
    amount: string;
    currency: string;
    status: string;
    method: string | null;
    captured_at: Date | null;
  }>(`
    SELECT
      p.id,
      p.order_id,
      o.order_number,
      u.name AS student_name,
      u.email AS student_email,
      p.razorpay_payment_id,
      p.razorpay_order_id,
      p.amount::text,
      p.currency,
      p.status::text,
      p.method,
      p.captured_at
    FROM public.payments p
    JOIN public.orders o ON o.id = p.order_id
    JOIN public.users u ON u.id = o.user_id
    ORDER BY p.captured_at DESC NULLS LAST, p.id DESC
    LIMIT 200
  `);

  return res.rows.map((r) => ({
    id: r.id,
    orderId: r.order_id,
    orderNumber: r.order_number,
    studentName: r.student_name,
    studentEmail: r.student_email,
    razorpayPaymentId: r.razorpay_payment_id,
    razorpayOrderId: r.razorpay_order_id,
    amount: Number(r.amount || 0),
    currency: r.currency || 'INR',
    status: r.status,
    method: r.method,
    capturedAt: r.captured_at ? new Date(r.captured_at).toISOString() : null,
  }));
}

export interface AdminRefundRow {
  id: string;
  orderId: string;
  orderNumber: string;
  studentName: string;
  studentEmail: string;
  amount: number;
  reason: string | null;
  processedByAdminId: string | null;
  createdAt: string;
}

export async function getAdminRefundsPage(opts?: {
  page?: number;
  pageSize?: number;
}): Promise<{
  items: AdminRefundRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}> {
  const pool = requirePool();
  const page = Math.max(1, Math.floor(opts?.page || 1));
  const pageSize = Math.min(200, Math.max(1, Math.floor(opts?.pageSize || 25)));
  const offset = (page - 1) * pageSize;

  const [countRes, res] = await Promise.all([
    pool.query<{ total: number }>('SELECT COUNT(*)::int AS total FROM public.refunds;'),
    pool.query<{
      id: string;
      order_id: string;
      order_number: string;
      student_name: string;
      student_email: string;
      amount: string;
      reason: string | null;
      processed_by_admin_id: string | null;
      created_at: Date;
    }>(
      `SELECT
         r.id,
         r.order_id,
         o.order_number,
         u.name AS student_name,
         u.email AS student_email,
         r.amount::text,
         r.reason,
         r.processed_by_admin_id,
         r.created_at
       FROM public.refunds r
       JOIN public.orders o ON o.id = r.order_id
       JOIN public.users u ON u.id = o.user_id
       ORDER BY r.created_at DESC, r.id DESC
       LIMIT $1 OFFSET $2`,
      [pageSize, offset]
    ),
  ]);

  const total = Number(countRes.rows[0]?.total || 0);
  return {
    items: res.rows.map((r) => ({
      id: r.id,
      orderId: r.order_id,
      orderNumber: r.order_number,
      studentName: r.student_name,
      studentEmail: r.student_email,
      amount: Number(r.amount || 0),
      reason: r.reason,
      processedByAdminId: r.processed_by_admin_id,
      createdAt: new Date(r.created_at).toISOString(),
    })),
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export async function getAdminRefundsList(): Promise<AdminRefundRow[]> {
  const pool = requirePool();
  const res = await pool.query<{
    id: string;
    order_id: string;
    order_number: string;
    student_name: string;
    student_email: string;
    amount: string;
    reason: string | null;
    processed_by_admin_id: string | null;
    created_at: Date;
  }>(`
    SELECT
      r.id,
      r.order_id,
      o.order_number,
      u.name AS student_name,
      u.email AS student_email,
      r.amount::text,
      r.reason,
      r.processed_by_admin_id,
      r.created_at
    FROM public.refunds r
    JOIN public.orders o ON o.id = r.order_id
    JOIN public.users u ON u.id = o.user_id
    ORDER BY r.created_at DESC
    LIMIT 100
  `);

  return res.rows.map((r) => ({
    id: r.id,
    orderId: r.order_id,
    orderNumber: r.order_number,
    studentName: r.student_name,
    studentEmail: r.student_email,
    amount: Number(r.amount || 0),
    reason: r.reason,
    processedByAdminId: r.processed_by_admin_id,
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

export interface AdminMaterialRow {
  id: string;
  title: string;
  type: string;
  durationSeconds: number;
  isPreview: boolean;
  sectionTitle: string;
  courseId: string;
  courseTitle: string;
}

export async function getAdminMaterialsList(instructorId?: string): Promise<AdminMaterialRow[]> {
  const pool = requirePool();
  const params: string[] = [];
  const whereClause = instructorId ? 'WHERE c.instructor_id = $1' : '';
  if (instructorId) params.push(instructorId);

  const res = await pool.query<{
    id: string;
    title: string;
    type: string;
    duration_seconds: number;
    is_preview: boolean;
    section_title: string;
    course_id: string;
    course_title: string;
  }>(
    `
    SELECT
      l.id,
      l.title,
      l.lesson_type::text AS type,
      l.duration_seconds,
      l.is_preview,
      s.title AS section_title,
      c.id AS course_id,
      c.title AS course_title
    FROM public.lessons l
    JOIN public.course_sections s ON s.id = l.section_id
    JOIN public.courses c ON c.id = l.course_id
    ${whereClause}
    ORDER BY c.title ASC, s.display_order ASC, l.display_order ASC
    LIMIT 300
  `,
    params
  );

  return res.rows.map((r) => ({
    id: r.id,
    title: r.title,
    type: r.type,
    durationSeconds: Number(r.duration_seconds || 0),
    isPreview: Boolean(r.is_preview),
    sectionTitle: r.section_title,
    courseId: r.course_id,
    courseTitle: r.course_title,
  }));
}

export interface AdminStudentProgressRow {
  id: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  courseId: string;
  courseTitle: string;
  completedLessonsCount: number;
  totalLessonsCount: number;
  progressPercentage: number;
  isCompleted: boolean;
  updatedAt: string;
}

export async function getAdminStudentProgressList(
  instructorId?: string
): Promise<AdminStudentProgressRow[]> {
  const pool = requirePool();
  const params: string[] = [];
  const whereClause = instructorId ? 'WHERE c.instructor_id = $1' : '';
  if (instructorId) params.push(instructorId);

  const res = await pool.query<{
    id: string;
    student_id: string;
    student_name: string;
    student_email: string;
    course_id: string;
    course_title: string;
    completed_lessons_count: number;
    total_lessons_count: number;
    progress_percentage: number;
    is_completed: boolean;
    updated_at: Date;
  }>(
    `
    SELECT
      cp.id,
      cp.student_id,
      u.name AS student_name,
      u.email AS student_email,
      cp.course_id,
      c.title AS course_title,
      cp.completed_lessons_count,
      cp.total_lessons_count,
      cp.progress_percentage,
      cp.is_completed,
      cp.updated_at
    FROM public.course_progress cp
    JOIN public.users u ON u.id = cp.student_id
    JOIN public.courses c ON c.id = cp.course_id
    ${whereClause}
    ORDER BY cp.updated_at DESC
    LIMIT 200
  `,
    params
  );

  return res.rows.map((r) => ({
    id: r.id,
    studentId: r.student_id,
    studentName: r.student_name,
    studentEmail: r.student_email,
    courseId: r.course_id,
    courseTitle: r.course_title,
    completedLessonsCount: Number(r.completed_lessons_count || 0),
    totalLessonsCount: Number(r.total_lessons_count || 0),
    progressPercentage: Number(r.progress_percentage || 0),
    isCompleted: Boolean(r.is_completed),
    updatedAt: new Date(r.updated_at).toISOString(),
  }));
}

export interface AdminCourseAnalyticsRow {
  courseId: string;
  courseTitle: string;
  status: string;
  activeEnrollments: number;
  avgCompletion: number;
}

export async function getAdminAnalyticsData(): Promise<{
  totalUsers: number;
  totalCourses: number;
  totalEnrollments: number;
  completedOrders: number;
  totalRevenue: number;
  totalRefunds: number;
  avgCompletionPercentage: number;
  byCourse: AdminCourseAnalyticsRow[];
}> {
  const pool = requirePool();

  const [summaryRes, byCourseRes] = await Promise.all([
    pool.query<{
      total_users: string;
      total_courses: string;
      total_enrollments: string;
      completed_orders: string;
      total_revenue: string;
      total_refunds: string;
      avg_completion: string;
    }>(`
      SELECT
        (SELECT COUNT(*) FROM public.users)::text AS total_users,
        (SELECT COUNT(*) FROM public.courses)::text AS total_courses,
        (SELECT COUNT(*) FROM public.enrollments WHERE status = 'active')::text AS total_enrollments,
        (SELECT COUNT(*) FROM public.orders WHERE status = 'completed')::text AS completed_orders,
        (SELECT COALESCE(SUM(total_amount), 0) FROM public.orders WHERE status = 'completed')::text AS total_revenue,
        (SELECT COALESCE(SUM(amount), 0) FROM public.refunds)::text AS total_refunds,
        (SELECT COALESCE(ROUND(AVG(progress_percentage)), 0) FROM public.course_progress)::text AS avg_completion
    `),
    pool.query<{
      course_id: string;
      course_title: string;
      status: string;
      active_enrollments: string;
      avg_completion: string;
    }>(`
      SELECT
        c.id AS course_id,
        c.title AS course_title,
        c.status::text,
        COUNT(e.id) FILTER (WHERE e.status = 'active')::text AS active_enrollments,
        COALESCE(ROUND(AVG(cp.progress_percentage)), 0)::text AS avg_completion
      FROM public.courses c
      LEFT JOIN public.enrollments e ON e.course_id = c.id
      LEFT JOIN public.course_progress cp ON cp.course_id = c.id
      GROUP BY c.id
      ORDER BY COUNT(e.id) FILTER (WHERE e.status = 'active') DESC, c.title ASC
    `),
  ]);

  const s = summaryRes.rows[0];
  return {
    totalUsers: Number(s?.total_users || 0),
    totalCourses: Number(s?.total_courses || 0),
    totalEnrollments: Number(s?.total_enrollments || 0),
    completedOrders: Number(s?.completed_orders || 0),
    totalRevenue: Number(s?.total_revenue || 0),
    totalRefunds: Number(s?.total_refunds || 0),
    avgCompletionPercentage: Number(s?.avg_completion || 0),
    byCourse: byCourseRes.rows.map((r) => ({
      courseId: r.course_id,
      courseTitle: r.course_title,
      status: r.status,
      activeEnrollments: Number(r.active_enrollments || 0),
      avgCompletion: Number(r.avg_completion || 0),
    })),
  };
}

export interface AdminCertificateRecord {
  id: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  courseId: string;
  courseTitle: string;
  enrollmentId?: string;
  certificateNumber: string;
  verificationCode: string;
  accreditationBadge: string;
  status: 'issued' | 'revoked';
  issuanceMode?: 'AUTOMATIC' | 'MANUAL' | 'LEGACY';
  manualOverrideReason?: string;
  issuedAt: string;
  revokedAt?: string;
  revocationReason?: string;
  reissuedAt?: string;
  reissuedFromCertificateId?: string;
}

export interface AdminCertificateManualStudent {
  id: string;
  name: string;
  email: string;
}

export interface AdminCertificateManualCourse {
  id: string;
  title: string;
  certificateEligible: boolean;
}

export interface AdminCertificateManualEnrollment {
  studentId: string;
  courseId: string;
  status: string;
  expiresAt: string | null;
  progressPercentage: number;
  isCompleted: boolean;
}

export interface CertificateSchemaCapabilities {
  certificatesTableReady: boolean;
  lifecycleColumnsReady: boolean;
}

export async function getAdminCertificatesData(): Promise<{
  migrationPending: boolean;
  schemaCapabilities: CertificateSchemaCapabilities;
  certificates: AdminCertificateRecord[];
  eligibleStudents: AdminStudentProgressRow[];
  manualStudents: AdminCertificateManualStudent[];
  manualCourses: AdminCertificateManualCourse[];
  manualEnrollments: AdminCertificateManualEnrollment[];
}> {
  const pool = requirePool();
  const [progress, studentsRes, coursesRes, enrollmentsRes] = await Promise.all([
    getAdminStudentProgressList(),
    pool.query<{ id: string; name: string; email: string }>(
      `SELECT id, name, email FROM public.users WHERE role = 'student' AND is_active = TRUE ORDER BY name ASC LIMIT 500`
    ),
    pool.query<{ id: string; title: string; certificate_eligible: boolean }>(
      `SELECT id, title, certificate_eligible FROM public.courses ORDER BY title ASC`
    ),
    pool.query<{
      student_id: string;
      course_id: string;
      status: string;
      expires_at: Date | null;
      progress_percentage: number | null;
      is_completed: boolean | null;
    }>(
      `SELECT e.student_id, e.course_id, e.status::text, e.expires_at,
              cp.progress_percentage, cp.is_completed
       FROM public.enrollments e
       LEFT JOIN public.course_progress cp
         ON cp.student_id = e.student_id AND cp.course_id = e.course_id
       ORDER BY e.enrolled_at DESC
       LIMIT 1000`
    ),
  ]);

  const eligibleStudents = progress.filter(
    (p) => p.isCompleted || p.progressPercentage >= 100
  );
  const manualStudents = studentsRes.rows;
  const manualCourses = coursesRes.rows.map((c) => ({
    id: c.id,
    title: c.title,
    certificateEligible: c.certificate_eligible !== false,
  }));
  const manualEnrollments = enrollmentsRes.rows.map((e) => ({
    studentId: e.student_id,
    courseId: e.course_id,
    status: e.status,
    expiresAt: e.expires_at ? new Date(e.expires_at).toISOString() : null,
    progressPercentage: Number(e.progress_percentage || 0),
    isCompleted: Boolean(e.is_completed),
  }));

  try {
    const res = await pool.query<{
      id: string;
      student_id: string;
      student_name: string;
      student_email: string;
      course_id: string;
      course_title: string;
      enrollment_id?: string | null;
      certificate_number: string;
      verification_code: string;
      accreditation_badge: string;
      status: string;
      issuance_mode?: string | null;
      manual_override_reason?: string | null;
      issued_at: Date;
      revoked_at: Date | null;
      revocation_reason: string | null;
      reissued_at?: Date | null;
      reissued_from_certificate_id?: string | null;
    }>(`
      SELECT
        c.id,
        c.student_id,
        c.student_name,
        u.email AS student_email,
        c.course_id,
        c.course_title,
        c.enrollment_id,
        c.certificate_number,
        c.verification_code,
        c.accreditation_badge,
        c.status,
        c.issuance_mode,
        c.manual_override_reason,
        c.issued_at,
        c.revoked_at,
        c.revocation_reason,
        c.reissued_at,
        c.reissued_from_certificate_id
      FROM public.certificates c
      JOIN public.users u ON u.id = c.student_id
      ORDER BY c.issued_at DESC
    `);

    return {
      migrationPending: false,
      schemaCapabilities: {
        certificatesTableReady: true,
        lifecycleColumnsReady: true,
      },
      eligibleStudents,
      manualStudents,
      manualCourses,
      manualEnrollments,
      certificates: res.rows.map((r) => ({
        id: r.id,
        studentId: r.student_id,
        studentName: r.student_name,
        studentEmail: r.student_email,
        courseId: r.course_id,
        courseTitle: r.course_title,
        enrollmentId: r.enrollment_id || undefined,
        certificateNumber: r.certificate_number,
        verificationCode: r.verification_code,
        accreditationBadge: r.accreditation_badge,
        status: r.status === 'revoked' ? 'revoked' : 'issued',
        issuanceMode:
          r.issuance_mode === 'MANUAL' ||
          r.issuance_mode === 'AUTOMATIC' ||
          r.issuance_mode === 'LEGACY'
            ? r.issuance_mode
            : undefined,
        manualOverrideReason: r.manual_override_reason || undefined,
        issuedAt: new Date(r.issued_at).toISOString(),
        revokedAt: r.revoked_at ? new Date(r.revoked_at).toISOString() : undefined,
        revocationReason: r.revocation_reason || undefined,
        reissuedAt: r.reissued_at ? new Date(r.reissued_at).toISOString() : undefined,
        reissuedFromCertificateId: r.reissued_from_certificate_id || undefined,
      })),
    };
  } catch (err: unknown) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
    if (code === '42703') {
      // Base certificates table exists, but 20261225000001 hardening columns are pending
      const baseRes = await pool.query<{
        id: string;
        student_id: string;
        student_name: string;
        student_email: string;
        course_id: string;
        course_title: string;
        certificate_number: string;
        verification_code: string;
        accreditation_badge: string;
        status: string;
        issued_at: Date;
        revoked_at: Date | null;
        revocation_reason: string | null;
      }>(`
        SELECT
          c.id, c.student_id, c.student_name, u.email AS student_email,
          c.course_id, c.course_title, c.certificate_number, c.verification_code,
          c.accreditation_badge, c.status, c.issued_at, c.revoked_at, c.revocation_reason
        FROM public.certificates c
        JOIN public.users u ON u.id = c.student_id
        ORDER BY c.issued_at DESC
      `);
      return {
        migrationPending: true,
        schemaCapabilities: {
          certificatesTableReady: true,
          lifecycleColumnsReady: false,
        },
        eligibleStudents,
        manualStudents,
        manualCourses,
        manualEnrollments,
        certificates: baseRes.rows.map((r) => ({
          id: r.id,
          studentId: r.student_id,
          studentName: r.student_name,
          studentEmail: r.student_email,
          courseId: r.course_id,
          courseTitle: r.course_title,
          certificateNumber: r.certificate_number,
          verificationCode: r.verification_code,
          accreditationBadge: r.accreditation_badge,
          status: r.status === 'revoked' ? 'revoked' : 'issued',
          issuedAt: new Date(r.issued_at).toISOString(),
          revokedAt: r.revoked_at ? new Date(r.revoked_at).toISOString() : undefined,
          revocationReason: r.revocation_reason || undefined,
        })),
      };
    }
    if (code === '42P01') {
      return {
        migrationPending: true,
        schemaCapabilities: {
          certificatesTableReady: false,
          lifecycleColumnsReady: false,
        },
        certificates: [],
        eligibleStudents,
        manualStudents,
        manualCourses,
        manualEnrollments,
      };
    }
    console.error('[GET_ADMIN_CERTIFICATES_DATA_ERROR]', {
      code: code || 'UNKNOWN',
      message: err instanceof Error ? err.message : 'Unknown query error',
    });
    throw err;
  }
}

export interface AdminAnnouncementRecord {
  id: string;
  title: string;
  message: string;
  targetAudience: 'all_students' | 'specific_course' | 'instructors' | 'administrators';
  courseId?: string;
  courseTitle?: string;
  status: 'draft' | 'scheduled' | 'published' | 'archived';
  scheduledFor?: string;
  publishedAt?: string;
  emailSentAt?: string;
  createdAt: string;
}

export async function getAdminAnnouncementsData(): Promise<{
  migrationPending: boolean;
  announcements: AdminAnnouncementRecord[];
}> {
  const pool = requirePool();
  try {
    const res = await pool.query<{
      id: string;
      title: string;
      message: string;
      target_audience: string;
      course_id: string | null;
      course_title: string | null;
      status: string;
      scheduled_for: Date | null;
      published_at: Date | null;
      email_sent_at: Date | null;
      created_at: Date;
    }>(`
      SELECT
        a.id,
        a.title,
        a.message,
        a.target_audience,
        a.course_id,
        c.title AS course_title,
        a.status,
        a.scheduled_for,
        a.published_at,
        a.email_sent_at,
        a.created_at
      FROM public.announcements a
      LEFT JOIN public.courses c ON c.id = a.course_id
      ORDER BY a.created_at DESC
    `);

    return {
      migrationPending: false,
      announcements: res.rows.map((r) => ({
        id: r.id,
        title: r.title,
        message: r.message,
        targetAudience: r.target_audience as AdminAnnouncementRecord['targetAudience'],
        courseId: r.course_id || undefined,
        courseTitle: r.course_title || undefined,
        status: r.status as AdminAnnouncementRecord['status'],
        scheduledFor: r.scheduled_for ? new Date(r.scheduled_for).toISOString() : undefined,
        publishedAt: r.published_at ? new Date(r.published_at).toISOString() : undefined,
        emailSentAt: r.email_sent_at ? new Date(r.email_sent_at).toISOString() : undefined,
        createdAt: new Date(r.created_at).toISOString(),
      })),
    };
  } catch (err: unknown) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
    if (code === '42P01') {
      return { migrationPending: true, announcements: [] };
    }
    throw err;
  }
}
