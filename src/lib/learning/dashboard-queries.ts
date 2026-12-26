import { getPool } from '@/lib/db/postgres';
import type { UserRole } from '@/lib/db/schema';
import { filterAndOrderApprovedCourses } from '@/lib/catalog/approved-courses';

function requirePool() {
  const pool = getPool();
  if (!pool) {
    throw new Error('PostgreSQL connection pool is not configured.');
  }
  return pool;
}

export interface LearningOverviewKpis {
  totalEnrolled: number;
  currentlyLearning: number;
  completedPrograms: number;
  liveCoursesCount: number;
  eLearningCoursesCount: number;
  certificatesCount: number;
  purchasesCount: number;
}

export interface RecommendedCourseItem {
  id: string;
  slug: string;
  title: string;
  categoryName: string;
  deliveryType: string;
  price: number;
  discountPrice: number;
  duration: string;
}

export interface ContinueLearningItem {
  enrollmentId: string;
  courseId: string;
  slug: string;
  title: string;
  thumbnailUrl: string | null;
  categoryName: string;
  deliveryType: string;
  progressPercentage: number;
  completedLessons: number;
  totalLessons: number;
  lastLessonId: string | null;
  lastLessonTitle: string | null;
  isCompleted: boolean;
  status: string;
  expiresAt: string | null;
}

export interface LiveTrainingItem {
  enrollmentId: string;
  courseId: string;
  courseTitle: string;
  categoryName: string;
  duration: string;
  instructorName: string;
  batch: {
    id: string;
    batchCode: string;
    title: string;
    scheduleDescription: string;
    instructorName: string;
    meetingLink: string | null;
    status: string;
    startDate: string | null;
  } | null;
  sessions: Array<{
    id: string;
    title: string;
    sessionDate: string;
    startTime: string;
    endTime: string;
    meetingLink: string | null;
    status: string;
  }>;
  attendanceRate: number | null;
}

export interface DashboardAnnouncementItem {
  id: string;
  title: string;
  message: string;
  targetAudience: string;
  courseTitle: string | null;
  authorName: string;
  publishedAt: string;
}

export interface DashboardCertificateItem {
  id: string;
  certificateNumber: string;
  verificationCode: string;
  courseId: string;
  courseTitle: string;
  accreditationBadge: string;
  issuedAt: string;
}

export interface InstructorCourseSummary {
  id: string;
  title: string;
  categoryName: string;
  deliveryType: string;
  isPublished: boolean;
}

export interface AdminPortalOverview {
  publishedCourses: number;
  activeStudents: number;
  publishedAnnouncements: number;
}

export interface LearningDashboardPayload {
  user: {
    id: string;
    name: string;
    email: string;
    role: UserRole;
  };
  kpis: LearningOverviewKpis;
  continueLearning: ContinueLearningItem[];
  liveTraining: LiveTrainingItem[];
  restrictedEnrollmentsCount: number;
  announcements: DashboardAnnouncementItem[];
  announcementsAvailable: boolean;
  certificates: DashboardCertificateItem[];
  instructorCourses: InstructorCourseSummary[];
  adminOverview: AdminPortalOverview | null;
  profileCompletionPct: number;
  recommendedCourses: RecommendedCourseItem[];
}

export async function getLearningDashboardData(user: {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}): Promise<LearningDashboardPayload> {
  const pool = requirePool();
  const nowMs = Date.now();

  // 1. Fetch all enrollments for this user with course metadata & progress
  const enrRes = await pool.query<{
    enrollment_id: string;
    course_id: string;
    slug: string;
    title: string;
    thumbnail_url: string | null;
    category_name: string;
    duration: string;
    instructor_name: string | null;
    enr_delivery_type: string | null;
    course_delivery_type: string;
    batch_id: string | null;
    status: string;
    enrolled_at: Date;
    expires_at: Date | null;
    progress_percentage: number | null;
    is_completed: boolean | null;
    last_lesson_id: string | null;
    last_lesson_title: string | null;
    completed_lessons_count: string;
    total_lessons_count: string;
  }>(
    `SELECT
       e.id AS enrollment_id,
       c.id AS course_id,
       c.slug,
       c.title,
       c.thumbnail_url,
       c.category_name,
       c.duration,
       c.instructor_name,
       e.delivery_type::text AS enr_delivery_type,
       c.delivery_type::text AS course_delivery_type,
       e.batch_id,
       e.status::text AS status,
       e.enrolled_at,
       e.expires_at,
       cp.progress_percentage,
       cp.is_completed,
       cp.last_lesson_id,
       ll.title AS last_lesson_title,
       (
         SELECT COUNT(*)::text
         FROM public.lesson_progress lp
         WHERE lp.student_id = e.student_id
           AND lp.course_id = e.course_id
           AND lp.is_completed = true
       ) AS completed_lessons_count,
       (
         SELECT COUNT(*)::text
         FROM public.lessons l
         WHERE l.course_id = c.id
       ) AS total_lessons_count
     FROM public.enrollments e
     JOIN public.courses c ON c.id = e.course_id
     LEFT JOIN public.course_progress cp
       ON cp.student_id = e.student_id AND cp.course_id = e.course_id
     LEFT JOIN public.lessons ll ON ll.id = cp.last_lesson_id
     WHERE e.student_id = $1
     ORDER BY e.enrolled_at DESC`,
    [user.id]
  );

  let restrictedEnrollmentsCount = 0;
  const eligibleRows = enrRes.rows.filter((row) => {
    const expired = Boolean(row.expires_at && new Date(row.expires_at).getTime() <= nowMs);
    const eligible = (row.status === 'active' || row.status === 'completed') && !expired;
    if (!eligible) restrictedEnrollmentsCount++;
    return eligible;
  });

  const eligibleCourseIds = eligibleRows.map((r) => r.course_id);

  // 2. Build Continue Learning & Live Training lists
  const continueLearning: ContinueLearningItem[] = [];
  const liveTraining: LiveTrainingItem[] = [];
  let currentlyLearning = 0;
  let completedPrograms = 0;
  let liveCoursesCount = 0;
  let eLearningCoursesCount = 0;

  for (const row of eligibleRows) {
    const effectiveDelivery = row.enr_delivery_type || row.course_delivery_type;
    const totalLessons = Number(row.total_lessons_count || 0);
    const completedLessons = Number(row.completed_lessons_count || 0);
    const computedPct =
      totalLessons > 0
        ? Math.min(100, Math.round((completedLessons / totalLessons) * 100))
        : Number(row.progress_percentage ?? 0);
    const progressPercentage = Math.max(computedPct, Number(row.progress_percentage ?? 0));
    const isCompleted =
      row.status === 'completed' || Boolean(row.is_completed) || progressPercentage >= 100;

    if (isCompleted) completedPrograms++;
    else currentlyLearning++;

    if (effectiveDelivery === 'LIVE_INSTRUCTOR_LED') {
      liveCoursesCount++;
    } else if (effectiveDelivery === 'RECORDED_SELF_PACED') {
      eLearningCoursesCount++;
    } else {
      liveCoursesCount++;
      eLearningCoursesCount++;
    }

    continueLearning.push({
      enrollmentId: row.enrollment_id,
      courseId: row.course_id,
      slug: row.slug,
      title: row.title,
      thumbnailUrl: row.thumbnail_url,
      categoryName: row.category_name,
      deliveryType: effectiveDelivery,
      progressPercentage: isCompleted ? 100 : progressPercentage,
      completedLessons,
      totalLessons,
      lastLessonId: row.last_lesson_id,
      lastLessonTitle: row.last_lesson_title,
      isCompleted,
      status: row.status,
      expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
    });

    if (effectiveDelivery === 'LIVE_INSTRUCTOR_LED' || effectiveDelivery === 'BOTH') {
      const batchRes = await pool.query<{
        id: string;
        batch_code: string;
        title: string;
        schedule_description: string;
        instructor_name: string;
        meeting_link: string | null;
        status: string;
        start_date: Date | null;
      }>(
        `SELECT id, batch_code, title, schedule_description, instructor_name, meeting_link, status::text AS status, start_date
         FROM public.live_batches
         WHERE ($1::varchar IS NOT NULL AND id = $1) OR course_id = $2
         ORDER BY CASE WHEN id = $1 THEN 0 ELSE 1 END, start_date DESC NULLS LAST
         LIMIT 1`,
        [row.batch_id, row.course_id]
      );
      const batch = batchRes.rows[0] || null;

      let sessions: LiveTrainingItem['sessions'] = [];
      let attendanceRate: number | null = null;
      if (batch) {
        const [sessRes, attRes] = await Promise.all([
          pool.query<{
            id: string;
            title: string;
            session_date: string;
            start_time: string;
            end_time: string;
            meeting_link: string | null;
            status: string;
          }>(
            `SELECT id, title, session_date::text AS session_date, start_time::text AS start_time, end_time::text AS end_time, meeting_link, status::text AS status
             FROM public.live_sessions
             WHERE batch_id = $1
             ORDER BY session_date ASC, start_time ASC
             LIMIT 4`,
            [batch.id]
          ),
          pool.query<{ total: string; present: string }>(
            `SELECT
               COUNT(*)::text AS total,
               COUNT(*) FILTER (WHERE status = 'present')::text AS present
             FROM public.attendance_records
             WHERE batch_id = $1 AND student_id = $2`,
            [batch.id, user.id]
          ),
        ]);
        sessions = sessRes.rows.map((s) => ({
          id: s.id,
          title: s.title,
          sessionDate: s.session_date,
          startTime: s.start_time,
          endTime: s.end_time,
          meetingLink: s.meeting_link,
          status: s.status,
        }));
        const totAtt = Number(attRes.rows[0]?.total || 0);
        const presAtt = Number(attRes.rows[0]?.present || 0);
        attendanceRate = totAtt > 0 ? Math.round((presAtt / totAtt) * 100) : null;
      }

      liveTraining.push({
        enrollmentId: row.enrollment_id,
        courseId: row.course_id,
        courseTitle: row.title,
        categoryName: row.category_name,
        duration: row.duration,
        instructorName: row.instructor_name || batch?.instructor_name || 'YSM Faculty',
        batch: batch
          ? {
              id: batch.id,
              batchCode: batch.batch_code,
              title: batch.title,
              scheduleDescription: batch.schedule_description,
              instructorName: batch.instructor_name,
              meetingLink: batch.meeting_link,
              status: batch.status,
              startDate: batch.start_date ? new Date(batch.start_date).toISOString() : null,
            }
          : null,
        sessions,
        attendanceRate,
      });
    }
  }

  // 3. Certificates belonging strictly to authenticated user
  let certificates: DashboardCertificateItem[] = [];
  try {
    const certRes = await pool.query<{
      id: string;
      certificate_number: string;
      verification_code: string;
      course_id: string;
      course_title: string;
      accreditation_badge: string;
      issued_at: Date;
    }>(
      `SELECT id, certificate_number, verification_code, course_id, course_title, accreditation_badge, issued_at
       FROM public.certificates
       WHERE student_id = $1 AND status = 'issued'
       ORDER BY issued_at DESC`,
      [user.id]
    );
    certificates = certRes.rows.map((c) => ({
      id: c.id,
      certificateNumber: c.certificate_number,
      verificationCode: c.verification_code,
      courseId: c.course_id,
      courseTitle: c.course_title,
      accreditationBadge: c.accreditation_badge,
      issuedAt: new Date(c.issued_at).toISOString(),
    }));
  } catch (err: unknown) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
    if (code !== '42P01') throw err;
  }

  // 4. Published Announcements with strict role & course audience targeting
  let announcements: DashboardAnnouncementItem[] = [];
  let announcementsAvailable = true;
  try {
    let annSql = '';
    let annParams: unknown[] = [];

    if (user.role === 'admin') {
      annSql = `
        SELECT a.id, a.title, a.message, a.target_audience, c.title AS course_title,
               COALESCE(u.name, 'YSM Administration') AS author_name,
               COALESCE(a.published_at, a.created_at) AS published_at
        FROM public.announcements a
        LEFT JOIN public.users u ON u.id = a.created_by
        LEFT JOIN public.courses c ON c.id = a.course_id
        WHERE a.status = 'published'
        ORDER BY COALESCE(a.published_at, a.created_at) DESC
        LIMIT 5
      `;
    } else if (user.role === 'instructor') {
      annSql = `
        SELECT a.id, a.title, a.message, a.target_audience, c.title AS course_title,
               COALESCE(u.name, 'YSM Administration') AS author_name,
               COALESCE(a.published_at, a.created_at) AS published_at
        FROM public.announcements a
        LEFT JOIN public.users u ON u.id = a.created_by
        LEFT JOIN public.courses c ON c.id = a.course_id
        WHERE a.status = 'published'
          AND a.target_audience IN ('instructors', 'all_students')
        ORDER BY COALESCE(a.published_at, a.created_at) DESC
        LIMIT 5
      `;
    } else {
      annSql = `
        SELECT a.id, a.title, a.message, a.target_audience, c.title AS course_title,
               COALESCE(u.name, 'YSM Administration') AS author_name,
               COALESCE(a.published_at, a.created_at) AS published_at
        FROM public.announcements a
        LEFT JOIN public.users u ON u.id = a.created_by
        LEFT JOIN public.courses c ON c.id = a.course_id
        WHERE a.status = 'published'
          AND (
            a.target_audience = 'all_students'
            OR (a.target_audience = 'specific_course' AND a.course_id = ANY($1::varchar[]))
          )
        ORDER BY COALESCE(a.published_at, a.created_at) DESC
        LIMIT 5
      `;
      annParams = [eligibleCourseIds];
    }

    const annRes = await pool.query<{
      id: string;
      title: string;
      message: string;
      target_audience: string;
      course_title: string | null;
      author_name: string;
      published_at: Date;
    }>(annSql, annParams);

    announcements = annRes.rows.map((a) => ({
      id: a.id,
      title: a.title,
      message: a.message,
      targetAudience: a.target_audience,
      courseTitle: a.course_title,
      authorName: a.author_name,
      publishedAt: new Date(a.published_at).toISOString(),
    }));
  } catch (err: unknown) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
    if (code === '42P01') {
      announcementsAvailable = false;
    } else {
      throw err;
    }
  }

  // 5. Role-specific context for Instructor & Admin (never fabricated student metrics)
  let instructorCourses: InstructorCourseSummary[] = [];
  if (user.role === 'instructor') {
    const instRes = await pool.query<{
      id: string;
      title: string;
      category_name: string;
      delivery_type: string;
      is_published: boolean;
    }>(
      `SELECT id, title, category_name, delivery_type::text AS delivery_type, is_published
       FROM public.courses
       WHERE instructor_id = $1 OR $1 = ANY(instructor_ids)
       ORDER BY title ASC`,
      [user.id]
    );
    instructorCourses = instRes.rows.map((c) => ({
      id: c.id,
      title: c.title,
      categoryName: c.category_name,
      deliveryType: c.delivery_type,
      isPublished: Boolean(c.is_published),
    }));
  }

  let adminOverview: AdminPortalOverview | null = null;
  if (user.role === 'admin') {
    const admRes = await pool.query<{
      published_courses: string;
      active_students: string;
      published_announcements: string;
    }>(`
      SELECT
        (SELECT COUNT(*)::text FROM public.courses WHERE is_published = true) AS published_courses,
        (SELECT COUNT(*)::text FROM public.users WHERE role = 'student' AND is_active = true) AS active_students,
        (SELECT COUNT(*)::text FROM public.announcements WHERE status = 'published') AS published_announcements
    `);
    adminOverview = {
      publishedCourses: Number(admRes.rows[0]?.published_courses || 0),
      activeStudents: Number(admRes.rows[0]?.active_students || 0),
      publishedAnnouncements: Number(admRes.rows[0]?.published_announcements || 0),
    };
  }

  const [purchasesRes, profileRes, recCoursesRes] = await Promise.all([
    pool.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM public.orders WHERE user_id = $1 AND status = 'completed'`,
      [user.id]
    ),
    pool.query<{
      name: string | null;
      email: string | null;
      phone: string | null;
      education_level: string | null;
      learning_goal: string | null;
      city: string | null;
    }>(
      `SELECT u.name, u.email, COALESCE(u.phone, sp.phone) AS phone,
              sp.education_level, sp.learning_goal, sp.city
       FROM public.users u
       LEFT JOIN public.student_profiles sp ON sp.user_id = u.id
       WHERE u.id = $1 LIMIT 1`,
      [user.id]
    ),
    pool.query<{
      id: string;
      slug: string;
      title: string;
      category_name: string;
      delivery_type: string;
      price: string;
      discount_price: string | null;
      discount_enabled: boolean | null;
      selling_price: string | null;
      duration: string;
    }>(
      `SELECT id, slug, title, category_name, delivery_type::text AS delivery_type,
              price::text, discount_price::text, discount_enabled, selling_price::text, duration,
              display_order
       FROM public.courses
       WHERE is_published = true
       ORDER BY display_order ASC`
    ),
  ]);

  const prof = profileRes.rows[0];
  const filledFields = prof
    ? [prof.name, prof.email, prof.phone, prof.education_level, prof.learning_goal, prof.city].filter(
        (v) => Boolean(v && v.trim().length > 0)
      ).length
    : 0;
  const profileCompletionPct = Math.round((filledFields / 6) * 100);

  const recommendedCourses: RecommendedCourseItem[] = filterAndOrderApprovedCourses(
    recCoursesRes.rows.map((c) => ({
      id: c.id,
      slug: c.slug,
      title: c.title,
      categoryName: c.category_name,
      deliveryType: c.delivery_type,
      price: Number(c.price),
      discountPrice:
        c.discount_enabled && c.discount_price !== null
          ? Number(c.discount_price)
          : Number(c.selling_price ?? c.price),
      duration: c.duration,
    }))
  ).slice(0, 4);

  return {
    user,
    kpis: {
      totalEnrolled: eligibleRows.length,
      currentlyLearning,
      completedPrograms,
      liveCoursesCount,
      eLearningCoursesCount,
      certificatesCount: certificates.length,
      purchasesCount: Number(purchasesRes.rows[0]?.cnt || 0),
    },
    continueLearning,
    liveTraining,
    restrictedEnrollmentsCount,
    announcements,
    announcementsAvailable,
    certificates,
    instructorCourses,
    adminOverview,
    profileCompletionPct,
    recommendedCourses,
  };
}
