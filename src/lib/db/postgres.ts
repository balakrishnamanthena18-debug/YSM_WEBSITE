/* eslint-disable @typescript-eslint/no-explicit-any */
import crypto from 'node:crypto';
import { Pool, PoolClient } from 'pg';
import { restoreCouponOnRefund } from '@/lib/payments/coupon-reservations';
import {
  LMSDatabase,
  User,
  StudentProfile,
  InstructorProfile,
  InstructorViewRecord,
  CourseCategory,
  Course,
  CourseDeliveryType,
  CourseSection,
  Lesson,
  LiveBatch,
  LiveSession,
  BatchEnrollment,
  AttendanceRecord,
  Enrollment,
  CourseProgress,
  LessonProgress,
  Order,
  Payment,
  Refund,
  Coupon,
  Certificate,
  AuditLog,
  PasswordResetToken,
} from './schema';

// Verified Supabase Root CA for strict production TLS certificate validation
const SUPABASE_ROOT_CA = `-----BEGIN CERTIFICATE-----
MIIDxDCCAqygAwIBAgIUbLxMod62P2ktCiAkxnKJwtE9VPYwDQYJKoZIhvcNAQEL
BQAwazELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5l
dyBDYXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJh
c2UgUm9vdCAyMDIxIENBMB4XDTIxMDQyODEwNTY1M1oXDTMxMDQyNjEwNTY1M1ow
azELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5ldyBD
YXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJhc2Ug
Um9vdCAyMDIxIENBMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAqQXW
QyHOB+qR2GJobCq/CBmQ40G0oDmCC3mzVnn8sv4XNeWtE5XcEL0uVih7Jo4Dkx1Q
DmGHBH1zDfgs2qXiLb6xpw/CKQPypZW1JssOTMIfQppNQ87K75Ya0p25Y3ePS2t2
GtvHxNjUV6kjOZjEn2yWEcBdpOVCUYBVFBNMB4YBHkNRDa/+S4uywAoaTWnCJLUi
cvTlHmMw6xSQQn1UfRQHk50DMCEJ7Cy1RxrZJrkXXRP3LqQL2ijJ6F4yMfh+Gyb4
O4XajoVj/+R4GwywKYrrS8PrSNtwxr5StlQO8zIQUSMiq26wM8mgELFlS/32Uclt
NaQ1xBRizkzpZct9DwIDAQABo2AwXjALBgNVHQ8EBAMCAQYwHQYDVR0OBBYEFKjX
uXY32CztkhImng4yJNUtaUYsMB8GA1UdIwQYMBaAFKjXuXY32CztkhImng4yJNUt
aUYsMA8GA1UdEwEB/wQFMAMBAf8wDQYJKoZIhvcNAQELBQADggEBAB8spzNn+4VU
tVxbdMaX+39Z50sc7uATmus16jmmHjhIHz+l/9GlJ5KqAMOx26mPZgfzG7oneL2b
VW+WgYUkTT3XEPFWnTp2RJwQao8/tYPXWEJDc0WVQHrpmnWOFKU/d3MqBgBm5y+6
jB81TU/RG2rVerPDWP+1MMcNNy0491CTL5XQZ7JfDJJ9CCmXSdtTl4uUQnSuv/Qx
Cea13BX2ZgJc7Au30vihLhub52De4P/4gonKsNHYdbWjg7OWKwNv/zitGDVDB9Y2
CMTyZKG3XEu5Ghl1LEnI3QmEKsqaCLv12BnVjbkSeZsMnevJPs1Ye6TjjJwdik5P
o/bKiIz+Fq8=
-----END CERTIFICATE-----`;

// Global cache for connection pooling across serverless invocations
declare global {
  var _pgPool: Pool | undefined;
  var _pgPoolUrl: string | undefined;
}

export function isStrictPostgresRuntime(): boolean {
  return process.env.VERCEL === '1' || process.env.NODE_ENV === 'production';
}

export function getCleanDatabaseUrl(): string | undefined {
  const raw = isStrictPostgresRuntime()
    ? process.env.DATABASE_URL
    : process.env.DATABASE_URL || process.env.DIRECT_URL;
  if (!raw) return undefined;
  const cleaned = raw.trim().replace(/^["']|["']$/g, '');
  return cleaned.length > 0 ? cleaned : undefined;
}

export function isPostgresConfigured(): boolean {
  const url = getCleanDatabaseUrl();
  return Boolean(url && url.length > 10);
}

export function assertDatabaseConfigured(): string {
  const url = getCleanDatabaseUrl();
  if (!url || url.length <= 10) {
    throw new Error(
      'DATABASE CONFIGURATION ERROR: DATABASE_URL is not configured. PostgreSQL is strictly required in Vercel Preview and Production environments.'
    );
  }
  return url;
}

export function getPool(): Pool | null {
  const connectionString = getCleanDatabaseUrl();
  if (!connectionString) return null;

  if (global._pgPool && global._pgPoolUrl !== connectionString) {
    global._pgPool.end().catch(() => {});
    global._pgPool = undefined;
    global._pgPoolUrl = undefined;
  }

  if (!global._pgPool) {
    const isServerless = process.env.VERCEL === '1' || process.env.AWS_LAMBDA_FUNCTION_NAME !== undefined;
    let isLoopback = false;
    try {
      const host = new URL(connectionString).hostname;
      isLoopback = host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
    } catch {
      isLoopback = false;
    }
    global._pgPool = new Pool({
      connectionString,
      ssl: isLoopback
        ? false
        : {
            ca: SUPABASE_ROOT_CA,
            rejectUnauthorized: true,
          },
      max: isServerless ? 2 : 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
    });
    global._pgPoolUrl = connectionString;
  }
  return global._pgPool;
}

export function requirePool(): Pool {
  assertDatabaseConfigured();
  const pool = getPool();
  if (!pool) {
    throw new Error('DATABASE CONFIGURATION ERROR: PostgreSQL connection pool could not be initialized.');
  }
  return pool;
}

export async function query<T = Record<string, unknown>>(
  text: string,
  params?: unknown[]
): Promise<T[]> {
  const pool = requirePool();
  const res = await pool.query(text, params);
  return res.rows as T[];
}

export async function withTransaction<T>(
  callback: (client: PoolClient) => Promise<T>
): Promise<T> {
  const pool = requirePool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/**
 * @deprecated Legacy bounded snapshot loader (queries capped at 100-2000 rows).
 * Do not use for analytics, exports, or full-table operations. Use targeted SQL
 * aggregates and paginated queries (e.g., `pgGetOrdersPage`, `pgGetUsersPage`) instead.
 *
 * Loads a bounded relational snapshot from PostgreSQL and maps snake_case columns
 * to standard LMSDatabase entity interfaces.
 */
export async function loadDatabaseFromPostgres(): Promise<LMSDatabase> {
  const pool = requirePool();

  const [
    usersRes,
    studentProfilesRes,
    instructorProfilesRes,
    categoriesRes,
    coursesRes,
    sectionsRes,
    lessonsRes,
    batchesRes,
    sessionsRes,
    batchEnrollmentsRes,
    attendanceRes,
    enrollmentsRes,
    courseProgressRes,
    lessonProgressRes,
    couponsRes,
    ordersRes,
    paymentsRes,
    refundsRes,
    auditLogsRes,
  ] = await Promise.all([
    pool.query('SELECT * FROM users ORDER BY created_at ASC LIMIT 500;'),
    pool.query('SELECT * FROM student_profiles LIMIT 500;'),
    pool.query('SELECT * FROM instructor_profiles LIMIT 200;'),
    pool.query('SELECT * FROM course_categories ORDER BY display_order ASC LIMIT 100;'),
    pool.query('SELECT * FROM courses ORDER BY display_order ASC LIMIT 200;'),
    pool.query('SELECT * FROM course_sections ORDER BY display_order ASC LIMIT 1000;'),
    pool.query('SELECT * FROM lessons ORDER BY position ASC LIMIT 2000;'),
    pool.query('SELECT * FROM live_batches ORDER BY start_date ASC LIMIT 200;'),
    pool.query('SELECT * FROM live_sessions ORDER BY session_number ASC LIMIT 1000;'),
    pool.query('SELECT * FROM batch_enrollments LIMIT 1000;'),
    pool.query('SELECT * FROM attendance_records LIMIT 1000;'),
    pool.query('SELECT * FROM enrollments ORDER BY enrolled_at DESC LIMIT 500;'),
    pool.query('SELECT * FROM course_progress ORDER BY updated_at DESC LIMIT 500;'),
    pool.query('SELECT * FROM lesson_progress ORDER BY last_watched_at DESC LIMIT 1000;'),
    pool.query('SELECT * FROM coupons ORDER BY created_at DESC LIMIT 200;'),
    pool.query('SELECT * FROM orders ORDER BY created_at DESC LIMIT 500;'),
    pool.query('SELECT * FROM payments ORDER BY captured_at DESC LIMIT 500;'),
    pool.query('SELECT * FROM refunds ORDER BY created_at DESC LIMIT 200;'),
    pool.query('SELECT * FROM audit_logs ORDER BY timestamp DESC LIMIT 500;'),
  ]);

  const users: User[] = usersRes.rows.map((r) => ({
    id: r.id,
    email: r.email,
    passwordHash: r.password_hash,
    salt: r.salt,
    name: r.name,
    phone: r.phone,
    role: r.role,
    avatarUrl: r.avatar_url,
    isActive: r.is_active,
    sessionVersion: typeof r.session_version === 'number' ? r.session_version : 1,
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
  }));

  const studentProfiles: StudentProfile[] = studentProfilesRes.rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    headline: r.headline || undefined,
    bio: r.bio || undefined,
    completedCoursesCount: r.completed_courses_count || 0,
    certificatesCount: r.certificates_count || 0,
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
  }));

  const instructorProfiles: InstructorProfile[] = instructorProfilesRes.rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    title: r.title || 'Senior Corporate Faculty',
    bio: r.bio || 'Senior technology professional with deep industry expertise in enterprise deployments.',
    expertise: r.expertise || ['Artificial Intelligence', 'Data Engineering'],
    assignedCourseIds: r.assigned_course_ids || [],
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
  }));

  const categories: CourseCategory[] = categoriesRes.rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    name: r.name,
    description: r.description,
    iconName: r.icon_name,
    displayOrder: r.display_order,
    isActive: r.is_active,
  }));

  const courses: Course[] = coursesRes.rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    title: r.title,
    subtitle: r.subtitle || '',
    description: r.description,
    overviewParagraphs: r.overview_paragraphs || [],
    categoryId: r.category_id,
    categorySlug: r.category_slug,
    categoryName: r.category_name,
    deliveryType: r.delivery_type,
    supportsELearning:
      typeof r.supports_e_learning === 'boolean'
        ? r.supports_e_learning
        : r.delivery_type === 'RECORDED_SELF_PACED',
    supportsLiveTraining:
      typeof r.supports_live_training === 'boolean'
        ? r.supports_live_training
        : r.delivery_type === 'LIVE_INSTRUCTOR_LED',
    duration: r.duration,
    durationValue: r.duration_value,
    durationUnit: r.duration_unit,
    skillLevel: r.skill_level,
    trainingMode: r.training_mode,
    price: Number(r.price),
    regularPrice: Number(r.regular_price),
    discountPrice: Number(r.discount_price),
    sellingPrice: Number(r.selling_price),
    discountPercentage: r.discount_percentage,
    discountEnabled: r.discount_enabled,
    discountStartsAt: r.discount_starts_at ? new Date(r.discount_starts_at).toISOString() : undefined,
    discountEndsAt: r.discount_ends_at ? new Date(r.discount_ends_at).toISOString() : undefined,
    validityType: r.validity_type,
    validityDuration: r.validity_duration,
    validityDurationUnit: r.validity_duration_unit,
    thumbnailUrl: r.thumbnail_url,
    bannerUrl: r.banner_url,
    promotionalVideoUrl: r.promotional_video_url,
    promoVideoUrl: r.promo_video_url,
    rating: Number(r.rating),
    reviewsCount: r.reviews_count,
    studentsCount: r.students_count,
    isPublished: r.is_published,
    status: r.status,
    isFeatured: r.is_featured,
    instructorId: r.instructor_id,
    instructorName: r.instructor_name,
    instructorTitle: r.instructor_title,
    instructorBio: r.instructor_bio,
    instructorAvatarUrl: r.instructor_avatar_url,
    instructorIds: r.instructor_ids || [],
    language: r.language,
    seoTitle: r.seo_title,
    seoDescription: r.seo_description,
    tags: r.tags || [],
    prerequisites: r.prerequisites || [],
    learningOutcomes: r.learning_outcomes || [],
    toolsCovered: r.tools_covered || [],
    featureBadges: r.feature_badges || [],
    certificateEligible: r.certificate_eligible,
    displayOrder: r.display_order,
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
  }));

  const sections: CourseSection[] = sectionsRes.rows.map((r) => ({
    id: r.id,
    courseId: r.course_id,
    title: r.title,
    displayOrder: r.display_order,
    isPublished: r.is_published,
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
  }));

  const lessons: Lesson[] = lessonsRes.rows.map((r) => ({
    id: r.id,
    sectionId: r.section_id,
    courseId: r.course_id,
    title: r.title,
    description: r.description,
    videoProvider: r.video_provider || 'youtube',
    videoId: r.video_id,
    videoUrl: r.video_url,
    durationSeconds: r.duration_seconds,
    lessonType: r.lesson_type,
    isFreePreview: r.is_free_preview,
    isPreview: r.is_preview,
    isRequired: r.is_required,
    isPublished: r.is_published,
    position: r.position,
    displayOrder: r.display_order,
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
  }));

  const liveBatches: LiveBatch[] = batchesRes.rows.map((r) => ({
    id: r.id,
    courseId: r.course_id,
    courseTitle: r.course_title,
    batchCode: r.batch_code,
    title: r.title,
    startDate: r.start_date ? new Date(r.start_date).toISOString().split('T')[0] : '',
    endDate: r.end_date ? new Date(r.end_date).toISOString().split('T')[0] : '',
    scheduleDescription: r.schedule_description,
    timeZone: r.time_zone,
    meetingPlatform: r.meeting_platform,
    meetingLink: r.meeting_link,
    meetingId: r.meeting_id,
    meetingPasscode: r.meeting_passcode,
    instructorId: r.instructor_id,
    instructorName: r.instructor_name,
    maxCapacity: r.max_capacity,
    enrolledCount: r.enrolled_count,
    status: r.status,
    isPublished: r.is_published,
    notes: r.notes,
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
  }));

  const liveSessions: LiveSession[] = sessionsRes.rows.map((r) => ({
    id: r.id,
    batchId: r.batch_id,
    sessionNumber: r.session_number,
    title: r.title,
    sessionDate: r.session_date ? new Date(r.session_date).toISOString().split('T')[0] : '',
    startTime: r.start_time,
    endTime: r.end_time,
    meetingPlatform: r.meeting_platform,
    meetingLink: r.meeting_link,
    meetingId: r.meeting_id,
    meetingPasscode: r.meeting_passcode,
    status: r.status,
    notes: r.notes,
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
  }));

  const batchEnrollments: BatchEnrollment[] = batchEnrollmentsRes.rows.map((r) => ({
    id: r.id,
    batchId: r.batch_id,
    studentId: r.student_id,
    courseId: r.course_id,
    enrolledAt: r.enrolled_at ? new Date(r.enrolled_at).toISOString() : new Date().toISOString(),
    status: r.status,
    attendanceRate: Number(r.attendance_rate),
  }));

  const attendanceRecords: AttendanceRecord[] = attendanceRes.rows.map((r) => ({
    id: r.id,
    batchId: r.batch_id,
    studentId: r.student_id,
    sessionDate: r.session_date ? new Date(r.session_date).toISOString().split('T')[0] : '',
    sessionTopic: r.session_topic,
    status: r.status,
    markedByInstructorId: r.marked_by_instructor_id,
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
  }));

  const enrollments: Enrollment[] = enrollmentsRes.rows.map((r) => ({
    id: r.id,
    studentId: r.student_id,
    courseId: r.course_id,
    deliveryType: r.delivery_type,
    batchId: r.batch_id,
    source: r.source,
    status: r.status,
    enrolledAt: r.enrolled_at ? new Date(r.enrolled_at).toISOString() : new Date().toISOString(),
    expiresAt: r.expires_at ? new Date(r.expires_at).toISOString() : undefined,
    completionPercentage: r.completion_percentage,
    lastAccessedAt: r.last_accessed_at ? new Date(r.last_accessed_at).toISOString() : new Date().toISOString(),
  }));

  const courseProgress: CourseProgress[] = courseProgressRes.rows.map((r) => ({
    id: r.id,
    enrollmentId: r.enrollment_id,
    studentId: r.student_id,
    courseId: r.course_id,
    completedLessonsCount: r.completed_lessons_count,
    totalLessonsCount: r.total_lessons_count,
    progressPercentage: r.progress_percentage,
    lastLessonId: r.last_lesson_id,
    isCompleted: r.is_completed,
    completedAt: r.completed_at ? new Date(r.completed_at).toISOString() : undefined,
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
  }));

  const lessonProgress: LessonProgress[] = lessonProgressRes.rows.map((r) => ({
    id: r.id,
    enrollmentId: r.enrollment_id,
    studentId: r.student_id,
    courseId: r.course_id,
    lessonId: r.lesson_id,
    isCompleted: r.is_completed,
    videoProgressSeconds: Number(r.video_progress_seconds),
    completedAt: r.completed_at ? new Date(r.completed_at).toISOString() : undefined,
    lastWatchedAt: r.last_watched_at ? new Date(r.last_watched_at).toISOString() : new Date().toISOString(),
  }));

  const coupons: Coupon[] = couponsRes.rows.map((r) => ({
    id: r.id,
    code: r.code,
    discountType: (r.discount_type as 'percentage' | 'fixed') || 'percentage',
    discountValue: Number(r.discount_value),
    minOrderValue: r.min_order_amount ? Number(r.min_order_amount) : undefined,
    maxDiscount: r.max_discount_amount ? Number(r.max_discount_amount) : undefined,
    usageLimit: r.max_uses ?? undefined,
    timesUsed: r.usage_count || 0,
    isActive: r.is_active,
    expiresAt: r.expires_at ? new Date(r.expires_at).toISOString() : undefined,
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
  }));

  const orders: Order[] = ordersRes.rows.map((r) => ({
    id: r.id,
    orderNumber: r.order_number,
    studentId: r.user_id,
    studentName: 'Priyanka Sharma',
    studentEmail: 'student@ysminfotech.com',
    items: [
      {
        id: `item_${r.id}`,
        orderId: r.id,
        courseId: r.course_id,
        courseTitle: r.course_title,
        courseSlug: r.course_slug,
        price: Number(r.base_price),
        discountPrice: Number(r.total_amount),
      },
    ],
    subtotalAmount: Number(r.base_price),
    discountAmount: Number(r.discount_amount),
    totalAmount: Number(r.total_amount),
    status: r.status,
    paymentMethod: 'razorpay',
    paymentId: r.razorpay_order_id,
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
  }));

  const payments: Payment[] = paymentsRes.rows.map((r) => ({
    id: r.id,
    orderId: r.order_id,
    studentId: r.student_id || 'usr_student_001',
    amount: Number(r.amount),
    currency: 'INR' as const,
    provider: 'razorpay' as const,
    razorpayOrderId: r.razorpay_order_id,
    razorpayPaymentId: r.razorpay_payment_id,
    razorpaySignature: r.razorpay_signature,
    status: (r.status as 'created' | 'authorized' | 'captured' | 'failed' | 'refunded') || 'captured',
    createdAt: r.captured_at ? new Date(r.captured_at).toISOString() : new Date().toISOString(),
    updatedAt: r.captured_at ? new Date(r.captured_at).toISOString() : new Date().toISOString(),
  }));

  const refunds: Refund[] = refundsRes.rows.map((r) => ({
    id: r.id,
    orderId: r.order_id,
    paymentId: r.payment_id,
    amount: Number(r.amount),
    reason: r.reason,
    status: 'completed' as const,
    processedByAdminId: r.processed_by_admin_id,
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
  }));

  const auditLogs: AuditLog[] = auditLogsRes.rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    userEmail: r.user_email || 'demo73313@gmail.com',
    action: r.action,
    entityType: r.entity_type,
    entityId: r.entity_id,
    details: r.metadata,
    createdAt: r.timestamp ? new Date(r.timestamp).toISOString() : new Date().toISOString(),
  }));

  return {
    users,
    studentProfiles,
    instructorProfiles,
    categories,
    courses,
    sections,
    lessons,
    resources: [],
    liveBatches,
    liveSessions,
    batchEnrollments,
    attendanceRecords,
    enrollments,
    courseProgress,
    lessonProgress,
    orders,
    payments,
    refunds,
    coupons,
    couponRedemptions: [],
    quizzes: [],
    quizAttempts: [],
    assignments: [],
    assignmentSubmissions: [],
    reviews: [],
    certificates: [],
    notifications: [],
    announcements: [],
    auditLogs,
  };
}

// Direct write operations to PostgreSQL
export async function pgUpsertCourse(course: Course): Promise<void> {
  const pool = requirePool();

  const sql = `
    INSERT INTO courses (
      id, slug, title, subtitle, description, overview_paragraphs, category_id, category_slug, category_name,
      delivery_type, duration, duration_value, duration_unit, skill_level, training_mode, price, regular_price,
      discount_price, selling_price, discount_percentage, discount_enabled, validity_type, validity_duration,
      thumbnail_url, banner_url, rating, reviews_count, students_count, is_published, status, is_featured,
      instructor_id, instructor_name, instructor_title, display_order, created_at, updated_at
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22,
      $23, $24, $25, $26, $27, $28, $29, $30, $31, $32, $33, $34, $35, $36, $37
    ) ON CONFLICT (id) DO UPDATE SET
      title = EXCLUDED.title,
      subtitle = EXCLUDED.subtitle,
      description = EXCLUDED.description,
      selling_price = EXCLUDED.selling_price,
      regular_price = EXCLUDED.regular_price,
      discount_price = EXCLUDED.discount_price,
      is_published = EXCLUDED.is_published,
      status = EXCLUDED.status,
      instructor_id = EXCLUDED.instructor_id,
      instructor_name = EXCLUDED.instructor_name,
      updated_at = NOW();
  `;

  await pool.query(sql, [
    course.id,
    course.slug,
    course.title,
    course.subtitle || '',
    course.description,
    course.overviewParagraphs || [],
    course.categoryId,
    course.categorySlug,
    course.categoryName,
    course.deliveryType,
    course.duration,
    course.durationValue || 8,
    course.durationUnit || 'Weeks',
    course.skillLevel || 'Intermediate',
    course.trainingMode || 'Online Virtual Interactive Classroom',
    course.price || 9999,
    course.regularPrice || 9999,
    course.discountPrice || 4999,
    course.sellingPrice || 4999,
    course.discountPercentage || 0,
    course.discountEnabled ?? true,
    course.validityType || 'lifetime',
    course.validityDuration || 365,
    course.thumbnailUrl || '/images/courses/ai-analytics-lab.webp',
    course.bannerUrl || '/images/courses/ai-analytics-lab.webp',
    course.rating || 5.0,
    course.reviewsCount || 0,
    course.studentsCount || 0,
    course.isPublished ?? false,
    course.status || 'draft',
    course.isFeatured ?? false,
    course.instructorId || 'usr_inst_001',
    course.instructorName || 'Dr. Rajesh Varma',
    course.instructorTitle || 'Faculty',
    course.displayOrder || 0,
    course.createdAt || new Date().toISOString(),
    course.updatedAt || new Date().toISOString(),
  ]);
}

export async function pgDeleteCourse(courseId: string): Promise<void> {
  const pool = requirePool();
  await pool.query('DELETE FROM courses WHERE id = $1;', [courseId]);
}

export async function pgUpsertSection(section: CourseSection): Promise<void> {
  const pool = requirePool();
  const sql = `
    INSERT INTO course_sections (id, course_id, title, display_order, is_published, created_at)
    VALUES ($1, $2, $3, $4, $5, $6)
    ON CONFLICT (id) DO UPDATE SET
      title = EXCLUDED.title,
      display_order = EXCLUDED.display_order,
      is_published = EXCLUDED.is_published;
  `;
  await pool.query(sql, [
    section.id,
    section.courseId,
    section.title,
    section.displayOrder || 0,
    section.isPublished ?? true,
    section.createdAt || new Date().toISOString(),
  ]);
}

export async function pgDeleteSection(sectionId: string): Promise<void> {
  const pool = requirePool();
  await pool.query('DELETE FROM course_sections WHERE id = $1;', [sectionId]);
}

export async function pgUpsertLesson(lesson: Lesson): Promise<void> {
  const pool = requirePool();
  const sql = `
    INSERT INTO lessons (
      id, section_id, course_id, title, description, video_provider, video_id, video_url,
      duration_seconds, lesson_type, is_free_preview, is_preview, is_required, is_published,
      position, display_order, created_at, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
    ON CONFLICT (id) DO UPDATE SET
      title = EXCLUDED.title,
      description = EXCLUDED.description,
      video_id = EXCLUDED.video_id,
      video_url = EXCLUDED.video_url,
      duration_seconds = EXCLUDED.duration_seconds,
      position = EXCLUDED.position,
      updated_at = NOW();
  `;
  await pool.query(sql, [
    lesson.id,
    lesson.sectionId,
    lesson.courseId,
    lesson.title,
    lesson.description || '',
    lesson.videoProvider || 'youtube',
    lesson.videoId,
    lesson.videoUrl,
    lesson.durationSeconds || 900,
    lesson.lessonType || 'video',
    lesson.isFreePreview ?? false,
    lesson.isPreview ?? false,
    lesson.isRequired ?? true,
    lesson.isPublished ?? true,
    lesson.position || 0,
    lesson.displayOrder || 0,
    lesson.createdAt || new Date().toISOString(),
    lesson.updatedAt || new Date().toISOString(),
  ]);
}

export async function pgDeleteLesson(lessonId: string): Promise<void> {
  const pool = requirePool();
  await pool.query('DELETE FROM lessons WHERE id = $1;', [lessonId]);
}

export async function pgUpsertLiveSession(sess: LiveSession): Promise<void> {
  const pool = requirePool();
  const sql = `
    INSERT INTO live_sessions (
      id, batch_id, session_number, title, session_date, start_time, end_time,
      meeting_platform, meeting_link, meeting_id, meeting_passcode, status, notes, created_at, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
    ON CONFLICT (id) DO UPDATE SET
      title = EXCLUDED.title,
      session_date = EXCLUDED.session_date,
      start_time = EXCLUDED.start_time,
      end_time = EXCLUDED.end_time,
      meeting_link = EXCLUDED.meeting_link,
      status = EXCLUDED.status,
      updated_at = NOW();
  `;
  await pool.query(sql, [
    sess.id,
    sess.batchId,
    sess.sessionNumber,
    sess.title,
    sess.sessionDate,
    sess.startTime,
    sess.endTime,
    sess.meetingPlatform || 'google_meet',
    sess.meetingLink || 'https://meet.google.com/ysm-infotech-live',
    sess.meetingId,
    sess.meetingPasscode,
    sess.status || 'scheduled',
    sess.notes,
    sess.createdAt || new Date().toISOString(),
    sess.updatedAt || new Date().toISOString(),
  ]);
}

export async function pgDeleteLiveSession(sessionId: string): Promise<void> {
  const pool = requirePool();
  await pool.query('DELETE FROM live_sessions WHERE id = $1;', [sessionId]);
}

export async function pgUpsertEnrollment(enr: Enrollment): Promise<void> {
  const pool = requirePool();
  const sql = `
    INSERT INTO enrollments (
      id, student_id, course_id, delivery_type, batch_id, source, status, enrolled_at, expires_at, completion_percentage, last_accessed_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
    ON CONFLICT (student_id, course_id) DO UPDATE SET
      status = EXCLUDED.status,
      completion_percentage = EXCLUDED.completion_percentage,
      last_accessed_at = NOW();
  `;
  await pool.query(sql, [
    enr.id,
    enr.studentId,
    enr.courseId,
    enr.deliveryType,
    enr.batchId || null,
    enr.source || 'purchase',
    enr.status || 'active',
    enr.enrolledAt || new Date().toISOString(),
    enr.expiresAt || null,
    enr.completionPercentage || 0,
    enr.lastAccessedAt || new Date().toISOString(),
  ]);
}

export async function pgUpsertLessonProgress(lp: LessonProgress): Promise<void> {
  const pool = requirePool();
  const sql = `
    INSERT INTO lesson_progress (
      id, enrollment_id, student_id, course_id, lesson_id, is_completed, video_progress_seconds, completed_at, last_watched_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
    ON CONFLICT (student_id, lesson_id) DO UPDATE SET
      is_completed = lesson_progress.is_completed OR EXCLUDED.is_completed,
      video_progress_seconds = GREATEST(lesson_progress.video_progress_seconds, EXCLUDED.video_progress_seconds),
      completed_at = COALESCE(lesson_progress.completed_at, EXCLUDED.completed_at),
      last_watched_at = NOW();
  `;
  await pool.query(sql, [
    lp.id,
    lp.enrollmentId,
    lp.studentId,
    lp.courseId,
    lp.lessonId,
    lp.isCompleted,
    lp.videoProgressSeconds || 0,
    lp.completedAt || null,
    lp.lastWatchedAt || new Date().toISOString(),
  ]);
}

export async function pgRecordPaymentAndFulfill(
  orderId: string,
  paymentId: string,
  razorpayOrderId?: string,
  signature?: string
): Promise<void> {
  await withTransaction(async (client) => {
    // 1. Mark order completed
    await client.query(
      `UPDATE orders SET status = 'completed', updated_at = NOW() WHERE id = $1;`,
      [orderId]
    );

    // 2. Fetch order to get user_id and course_id
    const orderRes = await client.query('SELECT * FROM orders WHERE id = $1;', [orderId]);
    if (orderRes.rows.length === 0) return;
    const order = orderRes.rows[0];

    // 3. Record payment
    const paymentRowId = `pay_${orderId}_${Date.now()}`;
    await client.query(
      `INSERT INTO payments (id, order_id, razorpay_payment_id, razorpay_order_id, razorpay_signature, amount, currency, status, captured_at)
       VALUES ($1, $2, $3, $4, $5, $6, 'INR', 'captured', NOW())
       ON CONFLICT (id) DO NOTHING;`,
      [
        paymentRowId,
        orderId,
        paymentId,
        razorpayOrderId || 'rzp_order_direct',
        signature || 'sig_verified',
        order.total_amount,
      ]
    );

    // 4. Upsert Enrollment (Delivery type preserved from course/order)
    await client.query(
      `INSERT INTO enrollments (id, student_id, course_id, delivery_type, source, status, enrolled_at, last_accessed_at)
       VALUES ($1, $2, $3, $4, 'purchase', 'active', NOW(), NOW())
       ON CONFLICT (student_id, course_id) DO UPDATE SET status = 'active', last_accessed_at = NOW();`,
      [
        `enr_${order.user_id}_${order.course_id}`,
        order.user_id,
        order.course_id,
        order.delivery_type,
      ]
    );

    // 5. If LIVE_INSTRUCTOR_LED, enroll in active cohort batch if available
    if (order.delivery_type === 'LIVE_INSTRUCTOR_LED') {
      const batchRes = await client.query(
        `SELECT id FROM live_batches 
         WHERE course_id = $1 AND status IN ('upcoming', 'ongoing') AND enrolled_count < max_capacity 
         ORDER BY start_date ASC LIMIT 1;`,
        [order.course_id]
      );
      if (batchRes.rows.length > 0) {
        const batchId = batchRes.rows[0].id;
        await client.query(
          `INSERT INTO batch_enrollments (id, batch_id, student_id, course_id, enrolled_at, status, attendance_rate)
           VALUES ($1, $2, $3, $4, NOW(), 'active', 100.00)
           ON CONFLICT (batch_id, student_id) DO UPDATE SET status = 'active';`,
          [`benr_${batchId}_${order.user_id}`, batchId, order.user_id, order.course_id]
        );
        await client.query(
          `UPDATE live_batches SET enrolled_count = enrolled_count + 1, updated_at = NOW() WHERE id = $1;`,
          [batchId]
        );
        await client.query(
          `UPDATE enrollments SET batch_id = $1 WHERE student_id = $2 AND course_id = $3;`,
          [batchId, order.user_id, order.course_id]
        );
      }
    }

    // 6. Write audit log record atomically
    await client.query(
      `INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, metadata, timestamp)
       VALUES ($1, $2, 'PAYMENT_CAPTURED_AND_FULFILLED', 'Order', $3, $4, NOW());`,
      [
        `aud_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        order.user_id,
        orderId,
        JSON.stringify({
          orderNumber: order.order_number,
          paymentId,
          amount: order.total_amount,
          deliveryType: order.delivery_type,
        }),
      ]
    );
  });
}

export async function pgUpsertLiveBatch(batch: LiveBatch): Promise<void> {
  const pool = requirePool();
  const sql = `
    INSERT INTO live_batches (
      id, course_id, course_title, batch_code, title, start_date, end_date,
      schedule_description, time_zone, meeting_platform, meeting_link, meeting_id,
      meeting_passcode, instructor_id, instructor_name, max_capacity, enrolled_count,
      status, is_published, notes, created_at, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22)
    ON CONFLICT (id) DO UPDATE SET
      title = EXCLUDED.title,
      start_date = EXCLUDED.start_date,
      end_date = EXCLUDED.end_date,
      schedule_description = EXCLUDED.schedule_description,
      meeting_platform = EXCLUDED.meeting_platform,
      meeting_link = EXCLUDED.meeting_link,
      meeting_id = EXCLUDED.meeting_id,
      meeting_passcode = EXCLUDED.meeting_passcode,
      instructor_id = EXCLUDED.instructor_id,
      instructor_name = EXCLUDED.instructor_name,
      max_capacity = EXCLUDED.max_capacity,
      enrolled_count = EXCLUDED.enrolled_count,
      status = EXCLUDED.status,
      is_published = EXCLUDED.is_published,
      notes = EXCLUDED.notes,
      updated_at = NOW();
  `;
  await pool.query(sql, [
    batch.id,
    batch.courseId,
    batch.courseTitle || '',
    batch.batchCode,
    batch.title,
    batch.startDate,
    batch.endDate,
    batch.scheduleDescription,
    batch.timeZone || 'Asia/Kolkata (IST)',
    batch.meetingPlatform || 'google_meet',
    batch.meetingLink || null,
    batch.meetingId || null,
    batch.meetingPasscode || null,
    batch.instructorId,
    batch.instructorName,
    batch.maxCapacity || 30,
    batch.enrolledCount || 0,
    batch.status || 'upcoming',
    batch.isPublished ?? true,
    batch.notes || null,
    batch.createdAt || new Date().toISOString(),
    batch.updatedAt || new Date().toISOString(),
  ]);
}

export async function pgDeleteLiveBatch(batchId: string): Promise<void> {
  const pool = requirePool();
  await pool.query('DELETE FROM live_batches WHERE id = $1;', [batchId]);
}

export async function pgUpsertBatchEnrollment(be: BatchEnrollment): Promise<void> {
  const pool = requirePool();
  const sql = `
    INSERT INTO batch_enrollments (id, batch_id, student_id, course_id, enrolled_at, status, attendance_rate)
    VALUES ($1, $2, $3, $4, $5, $6, $7)
    ON CONFLICT (batch_id, student_id) DO UPDATE SET
      status = EXCLUDED.status,
      attendance_rate = EXCLUDED.attendance_rate;
  `;
  await pool.query(sql, [
    be.id,
    be.batchId,
    be.studentId,
    be.courseId,
    be.enrolledAt || new Date().toISOString(),
    be.status || 'active',
    be.attendanceRate || 100.0,
  ]);
}

export async function pgUpsertAttendanceRecord(ar: AttendanceRecord): Promise<void> {
  const pool = requirePool();
  const sql = `
    INSERT INTO attendance_records (id, batch_id, student_id, session_date, session_topic, status, marked_by_instructor_id, created_at)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
    ON CONFLICT (batch_id, student_id, session_date) DO UPDATE SET
      status = EXCLUDED.status,
      session_topic = EXCLUDED.session_topic;
  `;
  await pool.query(sql, [
    ar.id,
    ar.batchId,
    ar.studentId,
    ar.sessionDate,
    ar.sessionTopic,
    ar.status || 'present',
    ar.markedByInstructorId,
    ar.createdAt || new Date().toISOString(),
  ]);
}

export async function pgUpsertCourseProgress(cp: CourseProgress): Promise<void> {
  const pool = requirePool();
  const sql = `
    INSERT INTO course_progress (
      id, enrollment_id, student_id, course_id, completed_lessons_count,
      total_lessons_count, progress_percentage, last_lesson_id, is_completed,
      completed_at, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
    ON CONFLICT (student_id, course_id) DO UPDATE SET
      completed_lessons_count = EXCLUDED.completed_lessons_count,
      total_lessons_count = EXCLUDED.total_lessons_count,
      progress_percentage = EXCLUDED.progress_percentage,
      last_lesson_id = EXCLUDED.last_lesson_id,
      is_completed = EXCLUDED.is_completed,
      completed_at = EXCLUDED.completed_at,
      updated_at = NOW();
  `;
  await pool.query(sql, [
    cp.id,
    cp.enrollmentId,
    cp.studentId,
    cp.courseId,
    cp.completedLessonsCount || 0,
    cp.totalLessonsCount || 0,
    cp.progressPercentage || 0,
    cp.lastLessonId || null,
    cp.isCompleted ?? false,
    cp.completedAt || null,
    cp.updatedAt || new Date().toISOString(),
  ]);
}

export async function pgUpsertUser(user: User): Promise<void> {
  const pool = requirePool();
  const sql = `
    INSERT INTO users (id, email, password_hash, salt, name, phone, role, avatar_url, is_active, created_at, updated_at)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
    ON CONFLICT (id) DO UPDATE SET
      name = EXCLUDED.name,
      email = EXCLUDED.email,
      phone = EXCLUDED.phone,
      avatar_url = EXCLUDED.avatar_url,
      is_active = EXCLUDED.is_active,
      updated_at = NOW();
  `;
  await pool.query(sql, [
    user.id,
    user.email,
    user.passwordHash,
    user.salt,
    user.name,
    user.phone || null,
    user.role,
    user.avatarUrl || null,
    user.isActive ?? true,
    user.createdAt || new Date().toISOString(),
    user.updatedAt || new Date().toISOString(),
  ]);
}

export async function pgUpsertOrder(
  order: Order,
  item?: { courseId: string; courseTitle: string; courseSlug: string; deliveryType: string }
): Promise<void> {
  const pool = requirePool();

  const firstItem = order.items && order.items.length > 0 ? order.items[0] : undefined;
  const courseId = item?.courseId || firstItem?.courseId || 'crs_live_001';
  const courseTitle = item?.courseTitle || firstItem?.courseTitle || 'Executive Training Course';
  const courseSlug = item?.courseSlug || firstItem?.courseSlug || 'executive-training-course';
  const deliveryType = item?.deliveryType || 'LIVE_INSTRUCTOR_LED';

  const sql = `
    INSERT INTO orders (
      id, order_number, user_id, course_id, course_title, course_slug,
      delivery_type, base_price, discount_amount, coupon_code, total_amount,
      currency, status, razorpay_order_id, created_at, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
    ON CONFLICT (id) DO UPDATE SET
      status = EXCLUDED.status,
      updated_at = NOW();
  `;
  await pool.query(sql, [
    order.id,
    order.orderNumber,
    order.studentId,
    courseId,
    courseTitle,
    courseSlug,
    deliveryType,
    order.subtotalAmount,
    order.discountAmount || 0,
    order.couponCode || null,
    order.totalAmount,
    'INR',
    order.status || 'pending',
    order.paymentId || null,
    order.createdAt || new Date().toISOString(),
    order.updatedAt || new Date().toISOString(),
  ]);
}

// -----------------------------------------------------------------------------
// POSTGRESQL ROW MAPPERS
// -----------------------------------------------------------------------------

export function rowToUser(r: any): User {
  return {
    id: r.id,
    email: r.email,
    passwordHash: r.password_hash,
    salt: r.salt,
    name: r.name,
    phone: r.phone,
    role: r.role,
    avatarUrl: r.avatar_url,
    isActive: r.is_active,
    sessionVersion: typeof r.session_version === 'number' ? r.session_version : 1,
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
  };
}

export function rowToCourse(r: any): Course {
  return {
    id: r.id,
    slug: r.slug,
    title: r.title,
    subtitle: r.subtitle || '',
    description: r.description,
    overviewParagraphs: r.overview_paragraphs || [],
    categoryId: r.category_id,
    categorySlug: r.category_slug,
    categoryName: r.category_name,
    deliveryType: r.delivery_type,
    supportsELearning:
      typeof r.supports_e_learning === 'boolean'
        ? r.supports_e_learning
        : r.delivery_type === 'RECORDED_SELF_PACED',
    supportsLiveTraining:
      typeof r.supports_live_training === 'boolean'
        ? r.supports_live_training
        : r.delivery_type === 'LIVE_INSTRUCTOR_LED',
    duration: r.duration,
    durationValue: r.duration_value,
    durationUnit: r.duration_unit,
    skillLevel: r.skill_level,
    trainingMode: r.training_mode,
    price: Number(r.price),
    regularPrice: Number(r.regular_price),
    discountPrice: Number(r.discount_price),
    sellingPrice: Number(r.selling_price),
    discountPercentage: r.discount_percentage,
    discountEnabled: r.discount_enabled,
    discountStartsAt: r.discount_starts_at ? new Date(r.discount_starts_at).toISOString() : undefined,
    discountEndsAt: r.discount_ends_at ? new Date(r.discount_ends_at).toISOString() : undefined,
    validityType: r.validity_type,
    validityDuration: r.validity_duration,
    validityDurationUnit: r.validity_duration_unit,
    thumbnailUrl: r.thumbnail_url,
    bannerUrl: r.banner_url,
    promotionalVideoUrl: r.promotional_video_url,
    promoVideoUrl: r.promo_video_url,
    rating: Number(r.rating),
    reviewsCount: r.reviews_count,
    studentsCount: r.students_count,
    isPublished: r.is_published,
    status: r.status,
    isFeatured: r.is_featured,
    instructorId: r.instructor_id,
    instructorName: r.instructor_name,
    instructorTitle: r.instructor_title,
    instructorBio: r.instructor_bio,
    instructorAvatarUrl: r.instructor_avatar_url,
    instructorIds: r.instructor_ids || [],
    language: r.language,
    seoTitle: r.seo_title,
    seoDescription: r.seo_description,
    tags: r.tags || [],
    prerequisites: r.prerequisites || [],
    learningOutcomes: r.learning_outcomes || [],
    toolsCovered: r.tools_covered || [],
    featureBadges: r.feature_badges || [],
    certificateEligible: r.certificate_eligible,
    displayOrder: r.display_order,
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
  };
}

export function rowToSection(r: any): CourseSection {
  return {
    id: r.id,
    courseId: r.course_id,
    title: r.title,
    displayOrder: r.display_order,
    isPublished: r.is_published,
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
  };
}

export function rowToLesson(r: any): Lesson {
  return {
    id: r.id,
    sectionId: r.section_id,
    courseId: r.course_id,
    title: r.title,
    description: r.description,
    videoProvider: r.video_provider || 'youtube',
    videoId: r.video_id,
    videoUrl: r.video_url,
    durationSeconds: r.duration_seconds,
    lessonType: r.lesson_type,
    isFreePreview: r.is_free_preview,
    isPreview: r.is_preview,
    isRequired: r.is_required,
    isPublished: r.is_published,
    position: r.position,
    displayOrder: r.display_order,
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
  };
}

export function rowToLiveBatch(r: any): LiveBatch {
  return {
    id: r.id,
    courseId: r.course_id,
    courseTitle: r.course_title,
    batchCode: r.batch_code,
    title: r.title,
    startDate: r.start_date ? new Date(r.start_date).toISOString().split('T')[0] : '',
    endDate: r.end_date ? new Date(r.end_date).toISOString().split('T')[0] : '',
    scheduleDescription: r.schedule_description,
    timeZone: r.time_zone,
    meetingPlatform: r.meeting_platform,
    meetingLink: r.meeting_link,
    meetingId: r.meeting_id,
    meetingPasscode: r.meeting_passcode,
    instructorId: r.instructor_id,
    instructorName: r.instructor_name,
    maxCapacity: r.max_capacity,
    enrolledCount: r.enrolled_count,
    status: r.status,
    isPublished: r.is_published,
    notes: r.notes,
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
  };
}

export function rowToLiveSession(r: any): LiveSession {
  return {
    id: r.id,
    batchId: r.batch_id,
    sessionNumber: r.session_number,
    title: r.title,
    sessionDate: r.session_date ? new Date(r.session_date).toISOString().split('T')[0] : '',
    startTime: r.start_time,
    endTime: r.end_time,
    meetingPlatform: r.meeting_platform,
    meetingLink: r.meeting_link,
    meetingId: r.meeting_id,
    meetingPasscode: r.meeting_passcode,
    status: r.status,
    notes: r.notes,
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
  };
}

export function rowToEnrollment(r: any): Enrollment & { studentName?: string; courseTitle?: string; studentEmail?: string } {
  return {
    id: r.id,
    studentId: r.student_id,
    studentName: r.student_name || undefined,
    studentEmail: r.student_email || undefined,
    courseId: r.course_id,
    courseTitle: r.course_title || undefined,
    deliveryType: r.delivery_type,
    batchId: r.batch_id,
    source: r.source,
    status: r.status,
    enrolledAt: r.enrolled_at ? new Date(r.enrolled_at).toISOString() : new Date().toISOString(),
    expiresAt: r.expires_at ? new Date(r.expires_at).toISOString() : undefined,
    completionPercentage: r.completion_percentage,
    lastAccessedAt: r.last_accessed_at ? new Date(r.last_accessed_at).toISOString() : new Date().toISOString(),
  };
}

export function rowToCourseProgress(r: any): CourseProgress {
  return {
    id: r.id,
    enrollmentId: r.enrollment_id,
    studentId: r.student_id,
    courseId: r.course_id,
    completedLessonsCount: r.completed_lessons_count,
    totalLessonsCount: r.total_lessons_count,
    progressPercentage: r.progress_percentage,
    lastLessonId: r.last_lesson_id,
    isCompleted: r.is_completed,
    completedAt: r.completed_at ? new Date(r.completed_at).toISOString() : undefined,
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
  };
}

export function rowToLessonProgress(r: any): LessonProgress {
  return {
    id: r.id,
    enrollmentId: r.enrollment_id,
    studentId: r.student_id,
    courseId: r.course_id,
    lessonId: r.lesson_id,
    isCompleted: r.is_completed,
    videoProgressSeconds: Number(r.video_progress_seconds),
    completedAt: r.completed_at ? new Date(r.completed_at).toISOString() : undefined,
    lastWatchedAt: r.last_watched_at ? new Date(r.last_watched_at).toISOString() : new Date().toISOString(),
  };
}

export function rowToOrder(r: any): Order {
  return {
    id: r.id,
    orderNumber: r.order_number,
    studentId: r.user_id,
    studentName: r.user_name || r.student_name || 'Student',
    studentEmail: r.user_email || r.student_email || '',
    items: [
      {
        id: `item_${r.id}`,
        orderId: r.id,
        courseId: r.course_id,
        courseTitle: r.course_title,
        courseSlug: r.course_slug,
        price: Number(r.base_price),
        discountPrice: Number(r.total_amount),
      },
    ],
    subtotalAmount: Number(r.base_price),
    discountAmount: Number(r.discount_amount),
    totalAmount: Number(r.total_amount),
    status: r.status,
    paymentMethod: 'razorpay',
    paymentId: r.razorpay_order_id,
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
  };
}

export function rowToCoupon(r: any): Coupon {
  return {
    id: r.id,
    code: r.code,
    discountType: (r.discount_type as 'percentage' | 'fixed') || 'percentage',
    discountValue: Number(r.discount_value),
    minOrderValue: r.min_order_amount ? Number(r.min_order_amount) : undefined,
    maxDiscount: r.max_discount_amount ? Number(r.max_discount_amount) : undefined,
    usageLimit: r.max_uses ?? undefined,
    timesUsed: r.usage_count || 0,
    isActive: r.is_active,
    expiresAt: r.expires_at ? new Date(r.expires_at).toISOString() : undefined,
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
  };
}

// -----------------------------------------------------------------------------
// DIRECT POSTGRESQL PRODUCTION GETTERS
// -----------------------------------------------------------------------------

export async function pgFindUserByEmail(email: string): Promise<User | undefined> {
  const rows = await query('SELECT * FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1;', [email.trim()]);
  return rows.length > 0 ? rowToUser(rows[0]) : undefined;
}

export async function pgFindUserById(id: string): Promise<User | undefined> {
  const rows = await query('SELECT * FROM users WHERE id = $1 LIMIT 1;', [id]);
  return rows.length > 0 ? rowToUser(rows[0]) : undefined;
}

export interface PaginationOptions {
  page?: number;
  pageSize?: number;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

const DEFAULT_MAX_LIST_LIMIT = 200;

function normalizePagination(opts?: PaginationOptions): { page: number; pageSize: number; offset: number } {
  const page = Math.max(1, Math.floor(opts?.page || 1));
  const pageSize = Math.min(DEFAULT_MAX_LIST_LIMIT, Math.max(1, Math.floor(opts?.pageSize || 50)));
  return { page, pageSize, offset: (page - 1) * pageSize };
}

export async function pgGetAllUsers(opts?: PaginationOptions): Promise<User[]> {
  const { pageSize, offset } = opts ? normalizePagination(opts) : { pageSize: DEFAULT_MAX_LIST_LIMIT, offset: 0 };
  const rows = await query('SELECT * FROM users ORDER BY created_at ASC LIMIT $1 OFFSET $2;', [pageSize, offset]);
  return rows.map(rowToUser);
}

export async function pgGetUsersPage(opts?: PaginationOptions): Promise<PaginatedResult<User>> {
  const { page, pageSize, offset } = normalizePagination(opts);
  const [countRows, rows] = await Promise.all([
    query<{ total: number }>('SELECT COUNT(*)::int AS total FROM users;'),
    query('SELECT * FROM users ORDER BY created_at DESC, id DESC LIMIT $1 OFFSET $2;', [pageSize, offset]),
  ]);
  const total = Number(countRows[0]?.total || 0);
  return {
    items: rows.map(rowToUser),
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export async function pgGetUserRoleCounts(): Promise<{
  admin: number;
  instructor: number;
  student: number;
  total: number;
}> {
  const rows = await query<{ role: string; count: number }>(
    'SELECT role, COUNT(*)::int AS count FROM users GROUP BY role;'
  );
  let admin = 0;
  let instructor = 0;
  let student = 0;
  let total = 0;
  for (const r of rows) {
    const count = Number(r.count || 0);
    total += count;
    if (r.role === 'admin') admin = count;
    else if (r.role === 'instructor') instructor = count;
    else if (r.role === 'student') student = count;
  }
  return { admin, instructor, student, total };
}

export async function pgGetCourseById(id: string): Promise<Course | undefined> {
  const rows = await query('SELECT * FROM courses WHERE id = $1 LIMIT 1;', [id]);
  return rows.length > 0 ? rowToCourse(rows[0]) : undefined;
}

export async function pgGetCourseBySlug(slug: string): Promise<Course | undefined> {
  const rows = await query('SELECT * FROM courses WHERE slug = $1 LIMIT 1;', [slug]);
  return rows.length > 0 ? rowToCourse(rows[0]) : undefined;
}

export async function pgGetAllCourses(): Promise<Course[]> {
  const rows = await query('SELECT * FROM courses ORDER BY display_order ASC LIMIT 200;');
  return rows.map(rowToCourse);
}

export async function pgGetPublishedCourses(): Promise<Course[]> {
  const rows = await query('SELECT * FROM courses WHERE is_published = true ORDER BY display_order ASC LIMIT 200;');
  return rows.map(rowToCourse);
}

export async function pgGetCategories(): Promise<CourseCategory[]> {
  const rows = await query('SELECT * FROM course_categories WHERE is_active = true ORDER BY display_order ASC LIMIT 100;');
  return rows.map((r: any) => ({
    id: r.id,
    slug: r.slug,
    name: r.name,
    description: r.description,
    displayOrder: r.display_order,
  }));
}

export async function pgGetAllInstructors(): Promise<InstructorViewRecord[]> {
  const rows = await query<any>(`
    SELECT u.id, u.name, u.email, u.avatar_url, u.is_active, u.role,
           p.title, p.bio, p.expertise
    FROM users u
    LEFT JOIN instructor_profiles p ON u.id = p.user_id
    WHERE u.role IN ('instructor', 'admin')
    ORDER BY u.is_active DESC, u.name ASC;
  `);
  const courseRows = await query<any>('SELECT id, instructor_id FROM courses;');

  return rows.map((u) => {
    const assignedCourseIds = courseRows
      .filter((c) => c.instructor_id === u.id)
      .map((c) => c.id);

    return {
      id: u.id,
      name: u.name,
      email: u.email,
      title: u.title || 'Senior Corporate Faculty',
      bio: u.bio || 'Senior technology professional with deep industry expertise in enterprise deployments.',
      expertise: Array.isArray(u.expertise) ? u.expertise : ['Artificial Intelligence', 'Data Engineering'],
      avatarUrl: u.avatar_url || undefined,
      assignedCourseIds,
      isActive: typeof u.is_active === 'boolean' ? u.is_active : true,
      role: u.role === 'admin' ? 'admin' : 'instructor',
    };
  });
}

export async function pgGetSectionsByCourseId(courseId: string): Promise<CourseSection[]> {
  const rows = await query('SELECT * FROM course_sections WHERE course_id = $1 ORDER BY display_order ASC;', [courseId]);
  return rows.map(rowToSection);
}

export async function pgGetLessonsByCourseId(courseId: string): Promise<Lesson[]> {
  const rows = await query(
    `SELECT l.*
     FROM lessons l
     LEFT JOIN course_sections s ON s.id = l.section_id
     WHERE l.course_id = $1
     ORDER BY COALESCE(s.display_order, 2147483647) ASC, l.display_order ASC, l.position ASC;`,
    [courseId]
  );
  return rows.map(rowToLesson);
}

export async function pgGetLessonById(id: string): Promise<Lesson | undefined> {
  const rows = await query('SELECT * FROM lessons WHERE id = $1 LIMIT 1;', [id]);
  return rows.length > 0 ? rowToLesson(rows[0]) : undefined;
}

export async function pgHasCourseAccess(studentId: string, courseId: string): Promise<boolean> {
  const user = await pgFindUserById(studentId);
  if (!user || !user.isActive) return false;
  if (user.role === 'admin') return true;

  const course = await pgGetCourseById(courseId);
  if (!course) return false;

  if (user.role === 'instructor') {
    if (course.instructorId === studentId || course.instructorIds?.includes(studentId)) {
      return true;
    }
  }

  if (course.deliveryType === 'RECORDED_SELF_PACED') {
    const enrRows = await query(
      "SELECT id FROM enrollments WHERE student_id = $1 AND course_id = $2 AND status = 'active' AND (expires_at IS NULL OR expires_at > NOW()) LIMIT 1;",
      [studentId, courseId]
    );
    return enrRows.length > 0;
  }

  const batchRows = await query(
    `SELECT b.id FROM batch_enrollments b
     JOIN live_batches lb ON b.batch_id = lb.id
     WHERE b.student_id = $1 AND b.course_id = $2 AND b.status = 'active' AND lb.status != 'cancelled'
     LIMIT 1;`,
    [studentId, courseId]
  );
  if (batchRows.length > 0) return true;

  const enrRows = await query(
    "SELECT id FROM enrollments WHERE student_id = $1 AND course_id = $2 AND status = 'active' AND (expires_at IS NULL OR expires_at > NOW()) LIMIT 1;",
    [studentId, courseId]
  );
  return enrRows.length > 0;
}

export async function pgGetAuthorizedLessonsForCourse(courseId: string, studentId?: string): Promise<Lesson[]> {
  const lessons = await pgGetLessonsByCourseId(courseId);
  const isEnrolled = studentId ? await pgHasCourseAccess(studentId, courseId) : false;

  return lessons.map((lesson) => {
    const isFree = Boolean(lesson.isFreePreview || lesson.isPreview);
    if (isEnrolled || isFree) {
      return {
        ...lesson,
        isFreePreview: isFree,
        isPreview: isFree,
      };
    }
    // Gated for unenrolled users: strip videoId & videoUrl
    return {
      ...lesson,
      isFreePreview: false,
      isPreview: false,
      videoId: undefined,
      videoUrl: undefined,
    };
  });
}

export async function pgGetEnrollment(studentId: string, courseId: string): Promise<Enrollment | undefined> {
  const rows = await query('SELECT * FROM enrollments WHERE student_id = $1 AND course_id = $2 LIMIT 1;', [studentId, courseId]);
  return rows.length > 0 ? rowToEnrollment(rows[0]) : undefined;
}

export async function pgGetEnrollmentsByStudentId(studentId: string): Promise<Enrollment[]> {
  const rows = await query(
    "SELECT * FROM enrollments WHERE student_id = $1 AND status = 'active' ORDER BY enrolled_at DESC LIMIT 100;",
    [studentId]
  );
  return rows.map(rowToEnrollment);
}

export async function pgGetAllEnrollments(opts?: PaginationOptions): Promise<Enrollment[]> {
  const { pageSize, offset } = opts ? normalizePagination(opts) : { pageSize: DEFAULT_MAX_LIST_LIMIT, offset: 0 };
  const rows = await query('SELECT * FROM enrollments ORDER BY enrolled_at DESC LIMIT $1 OFFSET $2;', [
    pageSize,
    offset,
  ]);
  return rows.map(rowToEnrollment);
}

export async function pgGetEnrollmentsPage(opts?: PaginationOptions): Promise<PaginatedResult<Enrollment>> {
  const { page, pageSize, offset } = normalizePagination(opts);
  const [countRows, rows] = await Promise.all([
    query<{ total: number }>('SELECT COUNT(*)::int AS total FROM enrollments;'),
    query('SELECT * FROM enrollments ORDER BY enrolled_at DESC, id DESC LIMIT $1 OFFSET $2;', [pageSize, offset]),
  ]);
  const total = Number(countRows[0]?.total || 0);
  return {
    items: rows.map(rowToEnrollment),
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export async function pgGetCourseProgress(studentId: string, courseId: string): Promise<CourseProgress | undefined> {
  const rows = await query(
    `SELECT cp.*
     FROM course_progress cp
     INNER JOIN enrollments e ON cp.enrollment_id = e.id
     WHERE cp.student_id = $1
       AND cp.course_id = $2
       AND e.student_id = $1
       AND e.course_id = $2
       AND e.status IN ('active', 'completed')
       AND (e.expires_at IS NULL OR e.expires_at > NOW())
     LIMIT 1;`,
    [studentId, courseId]
  );
  return rows.length > 0 ? rowToCourseProgress(rows[0]) : undefined;
}

export async function pgGetLessonProgress(studentId: string, lessonId: string): Promise<LessonProgress | undefined> {
  const rows = await query(
    `SELECT lp.*
     FROM lesson_progress lp
     INNER JOIN enrollments e ON lp.enrollment_id = e.id
     WHERE lp.student_id = $1
       AND lp.lesson_id = $2
       AND e.student_id = $1
       AND e.status IN ('active', 'completed')
       AND (e.expires_at IS NULL OR e.expires_at > NOW())
     LIMIT 1;`,
    [studentId, lessonId]
  );
  return rows.length > 0 ? rowToLessonProgress(rows[0]) : undefined;
}

export async function pgGetLessonProgressByCourse(studentId: string, courseId: string): Promise<LessonProgress[]> {
  const rows = await query(
    `SELECT lp.*
     FROM lesson_progress lp
     INNER JOIN enrollments e ON lp.enrollment_id = e.id
     WHERE lp.student_id = $1
       AND lp.course_id = $2
       AND e.student_id = $1
       AND e.course_id = $2
       AND e.status IN ('active', 'completed')
       AND (e.expires_at IS NULL OR e.expires_at > NOW())
     ORDER BY lp.last_watched_at DESC;`,
    [studentId, courseId]
  );
  return rows.map(rowToLessonProgress);
}

export async function pgMarkLessonCompleteTransactional(
  studentId: string,
  courseId: string,
  lessonId: string
): Promise<CourseProgress> {
  return await withTransaction(async (client) => {
    const userRes = await client.query('SELECT id, role, is_active FROM users WHERE id = $1 LIMIT 1;', [studentId]);
    if (userRes.rows.length === 0 || !userRes.rows[0].is_active) {
      throw new Error('UNAUTHORIZED: Active user account required.');
    }
    const userRow = userRes.rows[0];

    const lessonRes = await client.query('SELECT id, course_id FROM lessons WHERE id = $1 AND course_id = $2 LIMIT 1;', [
      lessonId,
      courseId,
    ]);
    if (lessonRes.rows.length === 0) {
      throw new Error('NOT_FOUND: Target lesson does not belong to specified course.');
    }

    const enrRes = await client.query(
      'SELECT * FROM enrollments WHERE student_id = $1 AND course_id = $2 LIMIT 1;',
      [studentId, courseId]
    );

    let enrollmentId: string | undefined;
    if (enrRes.rows.length > 0) {
      const enr = enrRes.rows[0];
      const isExpired = enr.expires_at ? new Date(enr.expires_at).getTime() <= Date.now() : false;
      if (enr.status !== 'active' && enr.status !== 'completed') {
        if (userRow.role !== 'admin' && userRow.role !== 'instructor') {
          throw new Error('FORBIDDEN: Active unexpired enrollment required to complete course lessons.');
        }
      }
      if (isExpired && userRow.role !== 'admin' && userRow.role !== 'instructor') {
        throw new Error('FORBIDDEN: Enrollment has expired.');
      }
      enrollmentId = enr.id;
    } else if (userRow.role === 'admin' || userRow.role === 'instructor') {
      const courseRes = await client.query('SELECT delivery_type FROM courses WHERE id = $1 LIMIT 1;', [courseId]);
      const deliveryType = courseRes.rows[0]?.delivery_type || 'RECORDED_SELF_PACED';
      enrollmentId = `enr_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      await client.query(
        `INSERT INTO enrollments (id, student_id, course_id, delivery_type, source, status, enrolled_at, completion_percentage, last_accessed_at)
         VALUES ($1, $2, $3, $4, 'manual_admin', 'active', NOW(), 0, NOW());`,
        [enrollmentId, studentId, courseId, deliveryType]
      );
    } else {
      throw new Error('FORBIDDEN: Active enrollment required to mark lesson complete.');
    }

    const existingLpRes = await client.query(
      'SELECT * FROM lesson_progress WHERE student_id = $1 AND lesson_id = $2 LIMIT 1;',
      [studentId, lessonId]
    );
    const existingLp = existingLpRes.rows[0];
    const lpId = existingLp?.id || `lp_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const videoProgressSeconds = Number(existingLp?.video_progress_seconds || 0);

    await client.query(
      `INSERT INTO lesson_progress (
         id, enrollment_id, student_id, course_id, lesson_id, is_completed, video_progress_seconds, completed_at, last_watched_at
       ) VALUES ($1, $2, $3, $4, $5, TRUE, $6, NOW(), NOW())
       ON CONFLICT (student_id, lesson_id) DO UPDATE SET
         is_completed = TRUE,
         completed_at = COALESCE(lesson_progress.completed_at, NOW()),
         last_watched_at = NOW();`,
      [lpId, enrollmentId, studentId, courseId, lessonId, videoProgressSeconds]
    );

    const totalReqRes = await client.query(
      'SELECT COUNT(*)::int AS total FROM lessons WHERE course_id = $1 AND COALESCE(is_required, TRUE) = TRUE;',
      [courseId]
    );
    const totalAllRes = await client.query('SELECT COUNT(*)::int AS total FROM lessons WHERE course_id = $1;', [courseId]);
    const requiredTotal = Number(totalReqRes.rows[0]?.total || 0);
    const useRequiredOnly = requiredTotal > 0;
    const totalLessonsCount = useRequiredOnly ? requiredTotal : Number(totalAllRes.rows[0]?.total || 0);

    const doneRes = await client.query(
      useRequiredOnly
        ? `SELECT COUNT(*)::int AS done
           FROM lesson_progress lp
           JOIN lessons l ON l.id = lp.lesson_id
           WHERE lp.student_id = $1 AND lp.course_id = $2 AND lp.is_completed = TRUE AND COALESCE(l.is_required, TRUE) = TRUE;`
        : 'SELECT COUNT(*)::int AS done FROM lesson_progress WHERE student_id = $1 AND course_id = $2 AND is_completed = TRUE;',
      [studentId, courseId]
    );
    const completedLessonsCount = Number(doneRes.rows[0]?.done || 0);
    const progressPercentage = Math.round((completedLessonsCount / Math.max(totalLessonsCount, 1)) * 100);
    const isCompleted = completedLessonsCount >= totalLessonsCount && totalLessonsCount > 0;

    const cpRes = await client.query(
      `INSERT INTO course_progress (
         id, enrollment_id, student_id, course_id, completed_lessons_count,
         total_lessons_count, progress_percentage, last_lesson_id, is_completed, completed_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
       ON CONFLICT (student_id, course_id) DO UPDATE SET
         completed_lessons_count = EXCLUDED.completed_lessons_count,
         total_lessons_count = EXCLUDED.total_lessons_count,
         progress_percentage = EXCLUDED.progress_percentage,
         last_lesson_id = EXCLUDED.last_lesson_id,
         is_completed = EXCLUDED.is_completed,
         completed_at = COALESCE(course_progress.completed_at, EXCLUDED.completed_at),
         updated_at = NOW()
       RETURNING *;`,
      [
        `cp_${studentId}_${courseId}`,
        enrollmentId,
        studentId,
        courseId,
        completedLessonsCount,
        totalLessonsCount,
        progressPercentage,
        lessonId,
        isCompleted,
        isCompleted ? new Date().toISOString() : null,
      ]
    );

    await client.query(
      'UPDATE enrollments SET completion_percentage = $1, last_accessed_at = NOW() WHERE id = $2;',
      [progressPercentage, enrollmentId]
    );

    if (isCompleted) {
      await client.query('SAVEPOINT sp_auto_cert;');
      try {
        const { issueCertificateWithExecutor } = await import('@/lib/certificates/service');
        const certRes = await issueCertificateWithExecutor(client, {
          studentId,
          courseId,
          issuanceMode: 'AUTOMATIC',
          actorUserId: studentId,
        });
        if (!certRes.success && certRes.migrationPending) {
          await client.query('ROLLBACK TO SAVEPOINT sp_auto_cert;');
        } else {
          await client.query('RELEASE SAVEPOINT sp_auto_cert;');
        }
      } catch (certErr) {
        await client.query('ROLLBACK TO SAVEPOINT sp_auto_cert;');
        console.error('[AUTO_CERT_ISSUANCE_NON_FATAL]', certErr);
      }
    }

    return rowToCourseProgress(cpRes.rows[0]);
  });
}

export async function pgGetOrderById(orderId: string): Promise<Order | undefined> {
  const rows = await query(
    `SELECT o.*, u.name AS user_name, u.email AS user_email
     FROM public.orders o
     LEFT JOIN public.users u ON u.id = o.user_id
     WHERE o.id = $1
     LIMIT 1;`,
    [orderId]
  );
  return rows.length > 0 ? rowToOrder(rows[0]) : undefined;
}

export async function pgGetOrdersByStudentId(studentId: string): Promise<Order[]> {
  const rows = await query(
    `SELECT o.*, u.name AS user_name, u.email AS user_email
     FROM public.orders o
     LEFT JOIN public.users u ON u.id = o.user_id
     WHERE o.user_id = $1
     ORDER BY o.created_at DESC;`,
    [studentId]
  );
  return rows.map(rowToOrder);
}

export async function pgGetAllOrders(opts?: PaginationOptions): Promise<Order[]> {
  const { pageSize, offset } = opts ? normalizePagination(opts) : { pageSize: DEFAULT_MAX_LIST_LIMIT, offset: 0 };
  const rows = await query(
    `SELECT o.*, u.name AS user_name, u.email AS user_email
     FROM public.orders o
     LEFT JOIN public.users u ON u.id = o.user_id
     ORDER BY o.created_at DESC
     LIMIT $1 OFFSET $2;`,
    [pageSize, offset]
  );
  return rows.map(rowToOrder);
}

export async function pgGetOrdersPage(opts?: PaginationOptions): Promise<PaginatedResult<Order>> {
  const { page, pageSize, offset } = normalizePagination(opts);
  const [countRows, rows] = await Promise.all([
    query<{ total: number }>('SELECT COUNT(*)::int AS total FROM orders;'),
    query(
      `SELECT o.*, u.name AS user_name, u.email AS user_email
       FROM orders o
       LEFT JOIN users u ON o.user_id = u.id
       ORDER BY o.created_at DESC, o.id DESC
       LIMIT $1 OFFSET $2;`,
      [pageSize, offset]
    ),
  ]);
  const total = Number(countRows[0]?.total || 0);
  return {
    items: rows.map(rowToOrder),
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export interface OrdersSummary {
  totalOrders: number;
  completedOrders: number;
  totalRevenue: number;
  totalCouponDiscount: number;
  couponOrdersCount: number;
}

export async function pgGetOrdersSummary(): Promise<OrdersSummary> {
  const rows = await query<{
    total_orders: number;
    completed_orders: number;
    total_revenue: string;
    total_coupon_discount: string;
    coupon_orders_count: number;
  }>(`
    SELECT
      COUNT(*)::int AS total_orders,
      COUNT(*) FILTER (WHERE status = 'completed')::int AS completed_orders,
      COALESCE(SUM(total_amount) FILTER (WHERE status = 'completed'), 0)::text AS total_revenue,
      COALESCE(SUM(discount_amount) FILTER (WHERE coupon_code IS NOT NULL AND coupon_code <> ''), 0)::text AS total_coupon_discount,
      COUNT(*) FILTER (WHERE coupon_code IS NOT NULL AND coupon_code <> '')::int AS coupon_orders_count
    FROM orders;
  `);
  const r = rows[0];
  return {
    totalOrders: Number(r?.total_orders || 0),
    completedOrders: Number(r?.completed_orders || 0),
    totalRevenue: Number(r?.total_revenue || 0),
    totalCouponDiscount: Number(r?.total_coupon_discount || 0),
    couponOrdersCount: Number(r?.coupon_orders_count || 0),
  };
}

export interface EligibleOrderForRefund {
  id: string;
  orderNumber: string;
  studentEmail: string;
  finalAmount: number;
}

export async function pgGetEligibleOrdersForRefundPage(
  opts?: PaginationOptions
): Promise<PaginatedResult<EligibleOrderForRefund>> {
  const { page, pageSize, offset } = normalizePagination(opts);
  const [countRows, rows] = await Promise.all([
    query<{ total: number }>("SELECT COUNT(*)::int AS total FROM orders WHERE status = 'completed';"),
    query<{
      id: string;
      order_number: string;
      student_email: string | null;
      user_id: string;
      total_amount: string;
    }>(
      `SELECT o.id, o.order_number, u.email AS student_email, o.user_id, o.total_amount::text
       FROM orders o
       LEFT JOIN users u ON o.user_id = u.id
       WHERE o.status = 'completed'
       ORDER BY o.created_at DESC, o.id DESC
       LIMIT $1 OFFSET $2;`,
      [pageSize, offset]
    ),
  ]);
  const total = Number(countRows[0]?.total || 0);
  return {
    items: rows.map((r) => ({
      id: r.id,
      orderNumber: r.order_number,
      studentEmail: r.student_email || r.user_id,
      finalAmount: Number(r.total_amount || 0),
    })),
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export async function pgGetAllCoupons(): Promise<Coupon[]> {
  const rows = await query('SELECT * FROM coupons ORDER BY created_at DESC;');
  return rows.map(rowToCoupon);
}

export async function pgGetCouponByCode(code: string): Promise<Coupon | undefined> {
  const rows = await query('SELECT * FROM coupons WHERE UPPER(code) = UPPER($1) LIMIT 1;', [code.trim()]);
  return rows.length > 0 ? rowToCoupon(rows[0]) : undefined;
}

export async function pgGetLiveBatches(courseId?: string): Promise<LiveBatch[]> {
  const sql = courseId
    ? 'SELECT * FROM live_batches WHERE course_id = $1 ORDER BY start_date ASC;'
    : 'SELECT * FROM live_batches ORDER BY start_date ASC;';
  const params = courseId ? [courseId] : [];
  const rows = await query(sql, params);
  return rows.map(rowToLiveBatch);
}

export async function pgGetLiveBatchById(batchId: string): Promise<LiveBatch | undefined> {
  const rows = await query('SELECT * FROM live_batches WHERE id = $1 LIMIT 1;', [batchId]);
  return rows.length > 0 ? rowToLiveBatch(rows[0]) : undefined;
}

export async function pgGetLiveSessions(
  batchId: string,
  options?: { studentId?: string; isAuthorized?: boolean }
): Promise<LiveSession[]> {
  const rows = await query('SELECT * FROM live_sessions WHERE batch_id = $1 ORDER BY session_number ASC;', [batchId]);
  const sessions = rows.map(rowToLiveSession);

  let isEnrolled = Boolean(options?.isAuthorized);
  if (!isEnrolled && options?.studentId) {
    const bRows = await query(
      "SELECT id FROM batch_enrollments WHERE batch_id = $1 AND student_id = $2 AND status = 'active' LIMIT 1;",
      [batchId, options.studentId]
    );
    isEnrolled = bRows.length > 0;
  }

  if (isEnrolled) {
    return sessions;
  }

  // Mask meeting link for unenrolled / public requests
  return sessions.map((s) => ({
    ...s,
    meetingLink: undefined,
    meetingId: undefined,
    meetingPasscode: undefined,
  }));
}

export async function pgGetLiveSessionById(sessionId: string): Promise<LiveSession | undefined> {
  const rows = await query('SELECT * FROM live_sessions WHERE id = $1 LIMIT 1;', [sessionId]);
  return rows.length > 0 ? rowToLiveSession(rows[0]) : undefined;
}

export async function pgGetBatchEnrollments(batchId?: string, studentId?: string): Promise<BatchEnrollment[]> {
  let sql = 'SELECT * FROM batch_enrollments';
  const conditions: string[] = [];
  const params: unknown[] = [];
  if (batchId) {
    params.push(batchId);
    conditions.push(`batch_id = $${params.length}`);
  }
  if (studentId) {
    params.push(studentId);
    conditions.push(`student_id = $${params.length}`);
  }
  if (conditions.length > 0) {
    sql += ` WHERE ${conditions.join(' AND ')}`;
  }
  sql += ' ORDER BY enrolled_at DESC;';
  const rows = await query(sql, params);
  return rows.map((r: any) => ({
    id: r.id,
    batchId: r.batch_id,
    studentId: r.student_id,
    courseId: r.course_id,
    enrolledAt: r.enrolled_at ? new Date(r.enrolled_at).toISOString() : new Date().toISOString(),
    status: r.status,
    attendanceRate: Number(r.attendance_rate),
  }));
}

export async function pgGetAttendanceRecords(batchId: string, studentId?: string): Promise<AttendanceRecord[]> {
  let sql = 'SELECT * FROM attendance_records WHERE batch_id = $1';
  const params: unknown[] = [batchId];
  if (studentId) {
    params.push(studentId);
    sql += ` AND student_id = $2`;
  }
  sql += ' ORDER BY session_date DESC;';
  const rows = await query(sql, params);
  return rows.map((r: any) => ({
    id: r.id,
    batchId: r.batch_id,
    studentId: r.student_id,
    sessionDate: r.session_date ? new Date(r.session_date).toISOString().split('T')[0] : '',
    sessionTopic: r.session_topic,
    status: r.status,
    markedByInstructorId: r.marked_by_instructor_id,
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
  }));
}

export async function pgGetStudentLiveTraining(studentId: string) {
  const enrollments = await pgGetEnrollmentsByStudentId(studentId);
  const liveBatches = await pgGetLiveBatches();
  const allCourses = await pgGetAllCourses();

  const results = [];
  for (const enr of enrollments.filter((e) => e.deliveryType === 'LIVE_INSTRUCTOR_LED')) {
    const course = allCourses.find((c) => c.id === enr.courseId);
    const batch = liveBatches.find((b) => b.id === enr.batchId) || liveBatches.find((b) => b.courseId === enr.courseId);
    if (!course) continue;

    const sessions = batch ? await pgGetLiveSessions(batch.id, { studentId, isAuthorized: true }) : [];
    const attendanceRecords = batch ? await pgGetAttendanceRecords(batch.id, studentId) : [];

    results.push({
      enrollment: enr,
      course,
      batch,
      sessions,
      attendanceRecords,
      attendanceRate: enr.completionPercentage || 100,
    });
  }
  return results;
}

export async function pgGetStudentELearning(studentId: string) {
  const rows = await query<{
    enrollment_row: Record<string, any>;
    course_row: Record<string, any>;
    progress_row: Record<string, any> | null;
    sections_count: number;
    lessons_count: number;
    completed_lessons: number;
  }>(
    `SELECT
       to_jsonb(e) AS enrollment_row,
       to_jsonb(c) AS course_row,
       CASE WHEN cp.id IS NOT NULL THEN to_jsonb(cp) ELSE NULL END AS progress_row,
       COALESCE(sec.cnt, 0)::int AS sections_count,
       COALESCE(les.cnt, 0)::int AS lessons_count,
       COALESCE(lp.cnt, 0)::int AS completed_lessons
     FROM enrollments e
     JOIN courses c
       ON c.id = e.course_id
     LEFT JOIN course_progress cp
       ON cp.student_id = e.student_id AND cp.course_id = e.course_id
     LEFT JOIN LATERAL (
       SELECT COUNT(*)::int AS cnt
       FROM course_sections cs
       WHERE cs.course_id = c.id
     ) sec ON TRUE
     LEFT JOIN LATERAL (
       SELECT COUNT(*)::int AS cnt
       FROM lessons l
       WHERE l.course_id = c.id
     ) les ON TRUE
     LEFT JOIN LATERAL (
       SELECT COUNT(*)::int AS cnt
       FROM lesson_progress p
       WHERE p.student_id = e.student_id
         AND p.course_id = c.id
         AND p.is_completed = true
     ) lp ON TRUE
     WHERE e.student_id = $1
       AND e.status = 'active'
       AND e.delivery_type = 'RECORDED_SELF_PACED'
     ORDER BY e.enrolled_at DESC
     LIMIT 100;`,
    [studentId]
  );

  return rows.map((r) => {
    const sectionsCount = Number(r.sections_count || 0);
    const totalLessons = Number(r.lessons_count || 0);
    const completedLessons = Number(r.completed_lessons || 0);
    const completionPercentage =
      totalLessons > 0 ? Math.round((completedLessons / totalLessons) * 100) : 0;

    return {
      enrollment: rowToEnrollment(r.enrollment_row),
      course: rowToCourse(r.course_row),
      progress: r.progress_row ? rowToCourseProgress(r.progress_row) : undefined,
      sectionsCount,
      lessonsCount: totalLessons,
      totalLessons,
      completedLessons,
      completionPercentage,
    };
  });
}

export function rowToAuditLog(r: any): AuditLog {
  let details: Record<string, unknown> | undefined = undefined;
  if (r.metadata) {
    if (typeof r.metadata === 'string') {
      try {
        details = JSON.parse(r.metadata);
      } catch {
        details = { raw: r.metadata };
      }
    } else if (typeof r.metadata === 'object') {
      details = r.metadata;
    }
  }

  return {
    id: r.id,
    userId: r.user_id,
    userEmail: r.user_email || 'demo73313@gmail.com',
    action: r.action,
    entityType: r.entity_type,
    entityId: r.entity_id,
    details,
    ipAddress: r.ip_address || undefined,
    createdAt: r.timestamp ? new Date(r.timestamp).toISOString() : new Date().toISOString(),
  };
}

export async function pgGetAdminDashboardStats() {
  const [courses, users, orders, enrollments, recentOrdersRows, recentEnrollmentsRows, recentAuditLogsRows] = await Promise.all([
    query<any>('SELECT status, COUNT(*)::int as count FROM courses GROUP BY status;'),
    query<any>('SELECT role, COUNT(*)::int as count FROM users GROUP BY role;'),
    query<any>("SELECT status, COUNT(*)::int as count, COALESCE(SUM(total_amount), 0)::int as revenue FROM orders GROUP BY status;"),
    query<any>("SELECT COUNT(*)::int as count FROM enrollments WHERE status = 'active';"),
    query<any>(`
      SELECT o.*, u.name as user_name, u.email as user_email
      FROM orders o
      LEFT JOIN users u ON o.user_id = u.id
      ORDER BY o.created_at DESC LIMIT 6;
    `),
    query<any>(`
      SELECT e.*, u.name as student_name, u.email as student_email, c.title as course_title
      FROM enrollments e
      LEFT JOIN users u ON e.student_id = u.id
      LEFT JOIN courses c ON e.course_id = c.id
      ORDER BY e.enrolled_at DESC LIMIT 6;
    `),
    query<any>(`
      SELECT a.*, u.email as user_email, u.name as user_name
      FROM audit_logs a
      LEFT JOIN users u ON a.user_id = u.id
      ORDER BY a.timestamp DESC LIMIT 8;
    `),
  ]);

  const completedOrders = orders.find((o) => o.status === 'completed');
  const pendingOrders = orders.find((o) => o.status === 'pending');
  const totalOrders = orders.reduce((acc, o) => acc + Number(o.count || 0), 0);
  const totalRevenue = Number(completedOrders?.revenue || 0);
  const totalStudents = Number(users.find((u) => u.role === 'student')?.count || 0);
  const totalInstructors = Number(users.find((u) => u.role === 'instructor')?.count || 0);
  const totalPublishedCourses = Number(courses.find((c) => c.status === 'published')?.count || 0);
  const totalDraftCourses = Number(courses.find((c) => c.status === 'draft')?.count || 0);
  const totalEnrollments = Number(enrollments[0]?.count || 0);

  return {
    totalStudents,
    totalInstructors,
    totalPublishedCourses,
    totalDraftCourses,
    totalEnrollments,
    totalOrders,
    completedOrdersCount: Number(completedOrders?.count || 0),
    pendingOrdersCount: Number(pendingOrders?.count || 0),
    totalRevenue,
    recentOrders: recentOrdersRows.map(rowToOrder),
    recentEnrollments: recentEnrollmentsRows.map(rowToEnrollment),
    recentAuditLogs: recentAuditLogsRows.map(rowToAuditLog),
  };
}

export async function pgToggleCouponActive(couponId: string): Promise<Coupon | undefined> {
  const rows = await query<any>(
    'UPDATE coupons SET is_active = NOT is_active WHERE id = $1 RETURNING *;',
    [couponId]
  );
  if (rows.length === 0) return undefined;
  return rowToCoupon(rows[0]);
}

export async function pgRefundOrder(
  orderId: string,
  adminUserId?: string,
  reason?: string,
  refundAmountInr?: number
): Promise<Order> {
  return await withTransaction(async (client) => {
    const orderRes = await client.query('SELECT * FROM orders WHERE id = $1 FOR UPDATE;', [orderId]);
    if (orderRes.rows.length === 0) throw new Error('Order not found.');
    const row = orderRes.rows[0];
    const totalAmount = Number(row.total_amount);
    const effectiveRefundAmount =
      refundAmountInr !== undefined && Number.isFinite(refundAmountInr)
        ? Number(refundAmountInr)
        : totalAmount;
    const isPartialRefund =
      refundAmountInr !== undefined &&
      effectiveRefundAmount > 0 &&
      effectiveRefundAmount < totalAmount;

    const paymentRes = await client.query('SELECT id FROM payments WHERE order_id = $1 LIMIT 1;', [orderId]);

    if (isPartialRefund) {
      if (paymentRes.rows.length > 0 && adminUserId) {
        await client.query(
          `INSERT INTO refunds (id, order_id, payment_id, amount, reason, processed_by_admin_id, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW());`,
          [
            `ref_${orderId}_${Date.now()}`,
            orderId,
            paymentRes.rows[0].id,
            effectiveRefundAmount,
            reason || 'Partial refund processed',
            adminUserId,
          ]
        );
      }

      if (adminUserId) {
        await client.query(
          `INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, metadata, timestamp)
           VALUES ($1, $2, 'ORDER_PARTIAL_REFUNDED', 'Order', $3, $4, NOW());`,
          [
            `aud_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
            adminUserId,
            orderId,
            JSON.stringify({
              orderNumber: row.order_number,
              refundAmount: effectiveRefundAmount,
              orderTotal: totalAmount,
              reason: reason || 'Partial refund processed',
            }),
          ]
        );
      }

      return rowToOrder(row);
    }

    if (row.status === 'refunded') {
      return rowToOrder(row);
    }

    await client.query("UPDATE orders SET status = 'refunded', updated_at = NOW() WHERE id = $1;", [orderId]);
    await client.query("UPDATE payments SET status = 'refunded' WHERE order_id = $1;", [orderId]);

    try {
      await client.query('SAVEPOINT sp_ref_att');
      await client.query(
        "UPDATE payment_attempts SET status = 'refunded', updated_at = NOW() WHERE order_id = $1 AND status = 'captured';",
        [orderId]
      );
      await client.query('RELEASE SAVEPOINT sp_ref_att');
    } catch (err: unknown) {
      const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
      if (code === '42P01') {
        await client.query('ROLLBACK TO SAVEPOINT sp_ref_att');
      } else {
        throw err;
      }
    }

    let courseIds: string[] = [];
    try {
      await client.query('SAVEPOINT sp_ref_oi');
      const oiRes = await client.query<{ course_id: string }>(
        'SELECT course_id FROM public.order_items WHERE order_id = $1;',
        [orderId]
      );
      courseIds = oiRes.rows.map((r) => r.course_id);
      await client.query('RELEASE SAVEPOINT sp_ref_oi');
    } catch (err: unknown) {
      const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
      if (code === '42P01') {
        await client.query('ROLLBACK TO SAVEPOINT sp_ref_oi');
      } else {
        throw err;
      }
    }
    if (courseIds.length === 0 && row.course_id) {
      courseIds = [row.course_id];
    }

    for (const cid of courseIds) {
      await client.query(
        "UPDATE enrollments SET status = 'suspended' WHERE student_id = $1 AND course_id = $2;",
        [row.user_id, cid]
      );
      await client.query(
        "UPDATE batch_enrollments SET status = 'suspended' WHERE student_id = $1 AND course_id = $2;",
        [row.user_id, cid]
      );
    }

    let insertedRefundId: string | null = null;
    if (paymentRes.rows.length > 0 && adminUserId) {
      insertedRefundId = `ref_${orderId}_${Date.now()}`;
      await client.query(
        `INSERT INTO refunds (id, order_id, payment_id, amount, reason, processed_by_admin_id, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW());`,
        [
          insertedRefundId,
          orderId,
          paymentRes.rows[0].id,
          totalAmount,
          reason || 'Customer refund requested',
          adminUserId,
        ]
      );
    }

    if (row.coupon_code && row.status === 'completed') {
      const cumRes = await client.query<{ sum_refunded: string }>(
        `SELECT COALESCE(SUM(amount), 0)::text AS sum_refunded FROM public.refunds WHERE order_id = $1`,
        [orderId]
      );
      const capturedAmt =
        paymentRes.rows[0]?.amount !== undefined
          ? Number(paymentRes.rows[0].amount)
          : totalAmount;
      await restoreCouponOnRefund(client, {
        orderId,
        couponCode: row.coupon_code,
        refundId: insertedRefundId,
        cumulativeRefundedAmount: Number(cumRes.rows[0]?.sum_refunded || totalAmount),
        capturedPaymentAmount: capturedAmt,
        isConfirmedFullRefund: totalAmount >= capturedAmt - 0.01,
      });
    }

    if (adminUserId) {
      await client.query(
        `INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, metadata, timestamp)
         VALUES ($1, $2, 'ORDER_REFUNDED', 'Order', $3, $4, NOW());`,
        [
          `aud_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          adminUserId,
          orderId,
          JSON.stringify({ orderNumber: row.order_number, amount: totalAmount, refundedCourses: courseIds, reason: reason || 'Customer refund requested' })
        ]
      );
    }

    const updatedRes = await client.query('SELECT * FROM orders WHERE id = $1;', [orderId]);
    return rowToOrder(updatedRes.rows[0]);
  });
}

export async function pgCanDeleteCourse(
  courseId: string
): Promise<{ canDelete: boolean; enrolledCount: number; message?: string }> {
  const rows = await query<any>(
    'SELECT COUNT(*)::int as count FROM enrollments WHERE course_id = $1;',
    [courseId]
  );
  const enrolledCount = Number(rows[0]?.count || 0);
  if (enrolledCount > 0) {
    return {
      canDelete: false,
      enrolledCount,
      message: `Course has ${enrolledCount} active or historical student enrollments. For data integrity, archive the course instead of deleting.`,
    };
  }
  return { canDelete: true, enrolledCount: 0 };
}

export async function pgLogAuditAction(
  userId: string,
  action: string,
  entityType: string,
  entityId: string,
  details?: Record<string, unknown>
): Promise<void> {
  const pool = requirePool();
  await pool.query(
    `INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, metadata, timestamp)
     VALUES ($1, $2, $3, $4, $5, $6, NOW());`,
    [
      `aud_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      userId,
      action,
      entityType,
      entityId,
      details ? JSON.stringify(details) : null,
    ]
  );
}

export async function pgGetCertificatesByStudentId(studentId: string): Promise<Certificate[]> {
  try {
    const issued = await query<any>(
      `SELECT id, student_id, student_name, course_id, course_title, certificate_number, verification_code, accreditation_badge, issued_at
       FROM public.certificates
       WHERE student_id = $1 AND status = 'issued'
       ORDER BY issued_at DESC;`,
      [studentId]
    );
    if (issued.length > 0) {
      return issued.map((c) => ({
        id: c.id,
        studentId: c.student_id,
        studentName: c.student_name,
        courseId: c.course_id,
        courseTitle: c.course_title,
        certificateNumber: c.certificate_number,
        verificationCode: c.verification_code,
        accreditationBadge: c.accreditation_badge || 'ISO 9001:2015 Certified',
        issuedAt: c.issued_at ? new Date(c.issued_at).toISOString() : new Date().toISOString(),
      }));
    }
  } catch (err: unknown) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
    if (code !== '42P01') throw err;
  }
  return [];
}

/**
 * Store a hashed single-use password reset token and invalidate any prior
 * unused reset tokens for the same user inside a transaction.
 */
export async function pgCreatePasswordResetToken(token: PasswordResetToken): Promise<void> {
  await withTransaction(async (client) => {
    await client.query(
      `UPDATE password_reset_tokens SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL AND id NOT LIKE 'inv_%';`,
      [token.userId]
    );
    await client.query(
      `INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, created_at)
       VALUES ($1, $2, $3, $4, $5);`,
      [token.id, token.userId, token.tokenHash, token.expiresAt, token.createdAt]
    );
  });
}

/**
 * Look up an unused, unexpired password reset token by its SHA-256 hash.
 */
export async function pgFindValidPasswordResetToken(
  tokenHash: string
): Promise<PasswordResetToken | undefined> {
  const rows = await query<any>(
    `SELECT * FROM password_reset_tokens
     WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW() AND id NOT LIKE 'inv_%'
     LIMIT 1;`,
    [tokenHash]
  );
  if (!rows[0]) return undefined;
  const r = rows[0];
  return {
    id: r.id,
    userId: r.user_id,
    tokenHash: r.token_hash,
    expiresAt: new Date(r.expires_at).toISOString(),
    usedAt: r.used_at ? new Date(r.used_at).toISOString() : undefined,
    createdAt: new Date(r.created_at).toISOString(),
  };
}

/**
 * Atomically consume a valid reset token, update the user's password hash/salt,
 * and invalidate any other pending tokens for that user.
 */
export async function pgResetUserPasswordWithToken(
  tokenHash: string,
  passwordHash: string,
  salt: string
): Promise<{ success: boolean; userId?: string }> {
  return await withTransaction(async (client) => {
    const tokenRes = await client.query(
      `UPDATE password_reset_tokens
       SET used_at = NOW()
       WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW() AND id NOT LIKE 'inv_%'
       RETURNING user_id;`,
      [tokenHash]
    );
    if (tokenRes.rows.length === 0) {
      return { success: false };
    }
    const userId = tokenRes.rows[0].user_id as string;

    const userRes = await client.query(
      `UPDATE users
       SET password_hash = $1,
           salt = $2,
           session_version = COALESCE(session_version, 1) + 1,
           updated_at = NOW()
       WHERE id = $3 AND is_active = TRUE
       RETURNING id;`,
      [passwordHash, salt, userId]
    );
    if (userRes.rows.length === 0) {
      throw new Error('Account not found or inactive.');
    }

    await client.query(
      `UPDATE password_reset_tokens
       SET used_at = NOW()
       WHERE user_id = $1 AND used_at IS NULL AND id NOT LIKE 'inv_%';`,
      [userId]
    );

    return { success: true, userId };
  });
}

/**
 * Atomically verify a 6-digit OTP for a user email inside a PostgreSQL transaction
 * with row locking (FOR UPDATE), enforce max failed attempts lockout, consume the
 * OTP as single-use, update password_hash/salt, and increment session_version.
 */
export async function pgVerifyAndResetPasswordWithOtp(
  email: string,
  otpCode: string,
  passwordHash: string,
  salt: string
): Promise<{ success: boolean; userId?: string; locked?: boolean }> {
  return await withTransaction(async (client) => {
    const userRes = await client.query(
      `SELECT id FROM users WHERE LOWER(email) = LOWER($1) AND is_active = TRUE LIMIT 1;`,
      [email.trim()]
    );
    if (userRes.rows.length === 0) {
      return { success: false };
    }
    const userId = userRes.rows[0].id as string;

    const tokRes = await client.query(
      `SELECT id, token_hash
       FROM password_reset_tokens
       WHERE user_id = $1 AND used_at IS NULL AND expires_at > NOW()
       ORDER BY created_at DESC
       LIMIT 1
       FOR UPDATE;`,
      [userId]
    );
    if (tokRes.rows.length === 0) {
      return { success: false };
    }

    const row = tokRes.rows[0];
    const maxAttempts = 5;
    const lockBucket = `otplock:${row.id}`;

    const expectedHash = crypto
      .createHash('sha256')
      .update(`${row.id}:${otpCode}`)
      .digest('hex');

    const storedBuf = Buffer.from(String(row.token_hash), 'utf8');
    const expectedBuf = Buffer.from(expectedHash, 'utf8');
    const isMatch =
      storedBuf.length === expectedBuf.length &&
      crypto.timingSafeEqual(storedBuf, expectedBuf);

    if (!isMatch) {
      const attemptRes = await client.query(
        `INSERT INTO auth_rate_limits (bucket_key, hit_count, window_expires_at, updated_at)
         VALUES ($1, 1, NOW() + INTERVAL '15 minutes', NOW())
         ON CONFLICT (bucket_key) DO UPDATE SET
           hit_count = auth_rate_limits.hit_count + 1,
           updated_at = NOW()
         RETURNING hit_count;`,
        [lockBucket]
      );
      const nextAttempts = Number(attemptRes.rows[0]?.hit_count ?? 1);
      const shouldLock = nextAttempts >= maxAttempts;
      if (shouldLock) {
        await client.query(
          `UPDATE password_reset_tokens SET used_at = NOW() WHERE id = $1;`,
          [row.id]
        );
      }
      return { success: false, locked: shouldLock };
    }

    const consumeRes = await client.query(
      `UPDATE password_reset_tokens
       SET used_at = NOW()
       WHERE id = $1 AND used_at IS NULL AND expires_at > NOW()
       RETURNING id;`,
      [row.id]
    );
    if (consumeRes.rows.length === 0) {
      return { success: false };
    }

    await client.query(
      `UPDATE users
       SET password_hash = $1,
           salt = $2,
           session_version = COALESCE(session_version, 1) + 1,
           updated_at = NOW()
       WHERE id = $3 AND is_active = TRUE;`,
      [passwordHash, salt, userId]
    );

    await client.query(
      `DO $$
       BEGIN
         IF to_regclass('public.user_sessions') IS NOT NULL THEN
           UPDATE public.user_sessions
           SET revoked_at = NOW(), revoke_reason = 'PASSWORD_RESET'
           WHERE user_id = $1 AND revoked_at IS NULL;
         END IF;
       END $$;`,
      [userId]
    );

    await client.query(
      `UPDATE password_reset_tokens
       SET used_at = NOW()
       WHERE user_id = $1 AND used_at IS NULL AND id NOT LIKE 'inv_%';`,
      [userId]
    );

    return { success: true, userId };
  });
}

/**
 * Atomically increment and evaluate a distributed rate-limit bucket in PostgreSQL.
 * Resets the counter if the previous window has expired and opportunistically
 * purges expired buckets.
 */
export async function pgConsumeRateLimitBucket(
  bucketKey: string,
  windowMs: number,
  maxRequests: number
): Promise<{ allowed: boolean; count: number }> {
  const rows = await query<{ hit_count: number }>(
    `INSERT INTO auth_rate_limits (bucket_key, hit_count, window_expires_at, updated_at)
     VALUES ($1, 1, NOW() + ($2 || ' milliseconds')::interval, NOW())
     ON CONFLICT (bucket_key) DO UPDATE SET
       hit_count = CASE
         WHEN auth_rate_limits.window_expires_at <= NOW() THEN 1
         ELSE auth_rate_limits.hit_count + 1
       END,
       window_expires_at = CASE
         WHEN auth_rate_limits.window_expires_at <= NOW() THEN NOW() + ($2 || ' milliseconds')::interval
         ELSE auth_rate_limits.window_expires_at
       END,
       updated_at = NOW()
     RETURNING hit_count;`,
    [bucketKey, String(windowMs)]
  );

  // Opportunistic cleanup of expired rate-limit buckets (~5% of requests)
  if (Math.random() < 0.05) {
    query('DELETE FROM auth_rate_limits WHERE window_expires_at <= NOW();').catch(() => {});
  }

  const count = rows[0]?.hit_count ?? maxRequests + 1;
  return { allowed: count <= maxRequests, count };
}

export async function pgCreateEnrollmentAtomic(params: {
  studentId: string;
  courseId: string;
  deliveryType: CourseDeliveryType;
  batchId?: string;
  source: Enrollment['source'];
  expiresAt?: string;
}): Promise<{
  enrollment: Enrollment;
  batch?: {
    id: string;
    batchCode: string;
    title: string;
    instructorName: string;
    scheduleDescription: string;
  };
}> {
  return await withTransaction(async (client) => {
    const existingRes = await client.query<{
      id: string;
      status: Enrollment['status'];
    }>(
      `SELECT id, status::text AS status
       FROM public.enrollments
       WHERE student_id = $1 AND course_id = $2
       FOR UPDATE;`,
      [params.studentId, params.courseId]
    );

    if (existingRes.rows.length > 0 && existingRes.rows[0].status === 'active') {
      throw new Error('DUPLICATE_ENROLLMENT: Student already has an active enrollment for this course.');
    }

    let resolvedBatch:
      | {
          id: string;
          batchCode: string;
          title: string;
          instructorName: string;
          scheduleDescription: string;
        }
      | undefined;

    if (params.deliveryType === 'LIVE_INSTRUCTOR_LED') {
      if (!params.batchId) {
        throw new Error('BATCH_REQUIRED: Please select a valid live batch/cohort.');
      }
      const batchRes = await client.query<{
        id: string;
        course_id: string;
        batch_code: string;
        title: string;
        instructor_name: string | null;
        schedule_description: string | null;
        max_capacity: number | null;
        status: string;
        is_published: boolean;
      }>(
        `SELECT id, course_id, batch_code, title, instructor_name, schedule_description,
                max_capacity, status::text AS status, is_published
         FROM public.live_batches
         WHERE id = $1
         FOR UPDATE;`,
        [params.batchId]
      );
      if (batchRes.rows.length === 0) {
        throw new Error('BATCH_NOT_FOUND: Selected live batch does not exist.');
      }
      const b = batchRes.rows[0];
      if (b.course_id !== params.courseId) {
        throw new Error('BATCH_COURSE_MISMATCH: Selected batch does not belong to the chosen course.');
      }
      if (!b.is_published || (b.status !== 'upcoming' && b.status !== 'ongoing')) {
        throw new Error('BATCH_UNAVAILABLE: Selected live batch is no longer active for enrollment.');
      }
      const capRes = await client.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt
         FROM public.batch_enrollments
         WHERE batch_id = $1 AND status = 'active' AND student_id != $2;`,
        [b.id, params.studentId]
      );
      const maxCap = Number(b.max_capacity || 0);
      if (maxCap > 0 && Number(capRes.rows[0]?.cnt || 0) >= maxCap) {
        throw new Error('BATCH_FULL: Selected live batch has reached maximum capacity.');
      }
      resolvedBatch = {
        id: b.id,
        batchCode: b.batch_code,
        title: b.title,
        instructorName: b.instructor_name || 'YSM Faculty',
        scheduleDescription: b.schedule_description || 'Schedule TBA',
      };
    }

    const now = new Date().toISOString();
    const enrollmentId =
      existingRes.rows[0]?.id ||
      `enr_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

    const batchIdValue =
      params.deliveryType === 'LIVE_INSTRUCTOR_LED' && resolvedBatch
        ? resolvedBatch.id
        : null;

    await client.query(
      `INSERT INTO public.enrollments (
         id, student_id, course_id, delivery_type, batch_id, source, status,
         enrolled_at, expires_at, completion_percentage, last_accessed_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, 'active', NOW(), $7, 0, NOW())
       ON CONFLICT (student_id, course_id) DO UPDATE SET
         delivery_type = EXCLUDED.delivery_type,
         batch_id = EXCLUDED.batch_id,
         source = EXCLUDED.source,
         status = 'active',
         enrolled_at = NOW(),
         expires_at = EXCLUDED.expires_at,
         last_accessed_at = NOW();`,
      [
        enrollmentId,
        params.studentId,
        params.courseId,
        params.deliveryType,
        batchIdValue,
        params.source,
        params.expiresAt || null,
      ]
    );

    if (params.deliveryType === 'LIVE_INSTRUCTOR_LED' && resolvedBatch) {
      await client.query(
        `INSERT INTO public.batch_enrollments (id, batch_id, student_id, course_id, enrolled_at, status, attendance_rate)
         VALUES ($1, $2, $3, $4, NOW(), 'active', 100)
         ON CONFLICT (batch_id, student_id) DO UPDATE SET
           status = 'active',
           course_id = EXCLUDED.course_id,
           enrolled_at = NOW();`,
        [`benr_${resolvedBatch.id}_${params.studentId}`, resolvedBatch.id, params.studentId, params.courseId]
      );
    }

    return {
      enrollment: {
        id: enrollmentId,
        studentId: params.studentId,
        courseId: params.courseId,
        deliveryType: params.deliveryType,
        batchId: batchIdValue || undefined,
        source: params.source,
        status: 'active',
        enrolledAt: now,
        expiresAt: params.expiresAt,
        completionPercentage: 0,
        lastAccessedAt: now,
      },
      batch: resolvedBatch,
    };
  });
}


