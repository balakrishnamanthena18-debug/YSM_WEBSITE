import { getPool } from '@/lib/db/postgres';
import type { UserRole } from '@/lib/db/schema';

export interface InstructorCourseRow {
  id: string;
  slug: string;
  title: string;
  category: string;
  deliveryType: string;
  status: string;
  isPublished: boolean;
  enrolledStudents: number;
  activeBatches: number;
  avgCompletion: number;
  updatedAt: string | null;
}

export interface InstructorActivityItem {
  id: string;
  courseId: string;
  courseTitle: string;
  studentName: string;
  completionPercentage: number;
  status: string;
  lastAccessedAt: string;
}

export interface InstructorDashboardStats {
  assignedCoursesCount: number;
  activeBatchesCount: number;
  enrolledStudentsCount: number;
  averageCompletionPercent: number;
  recentActivity: InstructorActivityItem[];
}

export interface InstructorStudentRow {
  enrollmentId: string;
  studentId: string;
  studentName: string;
  courseId: string;
  courseTitle: string;
  batchTitle: string | null;
  status: string;
  completionPercentage: number;
  lastAccessedAt: string | null;
}

export interface InstructorBatchRow {
  id: string;
  batchCode: string | null;
  title: string;
  courseId: string;
  courseTitle: string;
  startDate: string | null;
  endDate: string | null;
  scheduleDescription: string | null;
  timeZone: string | null;
  status: string;
  enrolledCount: number;
  maxCapacity: number | null;
  roster: Array<{
    studentId: string;
    studentName: string;
    status: string;
  }>;
}

export interface InstructorCurriculumSection {
  id: string;
  title: string;
  displayOrder: number;
  isPublished: boolean;
  lessonCount: number;
}

export interface InstructorResourceSummary {
  id: string;
  lessonId: string;
  title: string;
  fileExtension: string;
  isPublished: boolean;
}

export interface InstructorCourseWorkspace {
  course: InstructorCourseRow;
  batches: InstructorBatchRow[];
  sections: InstructorCurriculumSection[];
  resources: InstructorResourceSummary[];
  students: InstructorStudentRow[];
  below80Count: number;
}

/**
 * Strictly server-side instructor scoping.
 * - Instructors: ONLY courses where courses.instructor_id = user.id OR listed in instructor_profiles.assigned_course_ids.
 * - Admins: Retain universal preview bypass.
 * - Zero payment, order, refund, or authentication-sensitive fields are ever queried.
 */
async function getScopedCourseIds(userId: string, role: UserRole): Promise<string[] | null> {
  if (role === 'admin') {
    return null;
  }
  if (role !== 'instructor') {
    throw new Error('FORBIDDEN: Instructor or administrator access required.');
  }

  const pool = getPool();
  if (!pool) return [];

  const [byCol, byProfile] = await Promise.all([
    pool.query<{ id: string }>(
      `SELECT id FROM public.courses WHERE instructor_id = $1`,
      [userId]
    ),
    pool
      .query<{ assigned_course_ids: string[] | null }>(
        `SELECT assigned_course_ids FROM public.instructor_profiles WHERE user_id = $1 LIMIT 1`,
        [userId]
      )
      .catch(() => ({ rows: [] as Array<{ assigned_course_ids: string[] | null }> })),
  ]);

  const ids = new Set<string>(byCol.rows.map((r) => r.id));
  const extra = byProfile.rows[0]?.assigned_course_ids;
  if (Array.isArray(extra)) {
    for (const cid of extra) {
      if (cid) ids.add(cid);
    }
  }
  return Array.from(ids);
}

export async function getInstructorAssignedCourses(
  userId: string,
  role: UserRole
): Promise<InstructorCourseRow[]> {
  const pool = getPool();
  if (!pool) return [];

  const scopeIds = await getScopedCourseIds(userId, role);
  if (scopeIds !== null && scopeIds.length === 0) {
    return [];
  }

  const whereSql = scopeIds === null ? '' : 'WHERE c.id = ANY($1::text[])';
  const params = scopeIds === null ? [] : [scopeIds];

  const res = await pool.query<{
    id: string;
    slug: string;
    title: string;
    category: string;
    delivery_type: string;
    status: string;
    is_published: boolean;
    updated_at: Date | null;
    enrolled_students: number;
    active_batches: number;
    avg_completion: string;
  }>(
    `SELECT
       c.id,
       c.slug,
       c.title,
       COALESCE(c.category, 'General') AS category,
       c.delivery_type::text AS delivery_type,
       COALESCE(c.status::text, 'published') AS status,
       COALESCE(c.is_published, false) AS is_published,
       c.updated_at,
       COUNT(DISTINCT e.student_id) FILTER (WHERE e.status::text = 'active')::int AS enrolled_students,
       (
         SELECT COUNT(*)::int FROM public.live_batches b
         WHERE b.course_id = c.id
           AND LOWER(COALESCE(b.status::text, 'active')) IN ('active', 'upcoming', 'live', 'ongoing')
       ) AS active_batches,
       COALESCE(ROUND(AVG(e.completion_percentage) FILTER (WHERE e.status::text = 'active')), 0)::text AS avg_completion
     FROM public.courses c
     LEFT JOIN public.enrollments e ON e.course_id = c.id
     ${whereSql}
     GROUP BY c.id
     ORDER BY c.display_order ASC, c.title ASC`,
    params
  );

  return res.rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    title: r.title,
    category: r.category,
    deliveryType: r.delivery_type,
    status: r.status,
    isPublished: r.is_published,
    enrolledStudents: Number(r.enrolled_students || 0),
    activeBatches: Number(r.active_batches || 0),
    avgCompletion: Number(r.avg_completion || 0),
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : null,
  }));
}

export async function getInstructorDashboardStats(
  userId: string,
  role: UserRole
): Promise<InstructorDashboardStats> {
  const pool = getPool();
  if (!pool) {
    return {
      assignedCoursesCount: 0,
      activeBatchesCount: 0,
      enrolledStudentsCount: 0,
      averageCompletionPercent: 0,
      recentActivity: [],
    };
  }

  const scopeIds = await getScopedCourseIds(userId, role);
  if (scopeIds !== null && scopeIds.length === 0) {
    return {
      assignedCoursesCount: 0,
      activeBatchesCount: 0,
      enrolledStudentsCount: 0,
      averageCompletionPercent: 0,
      recentActivity: [],
    };
  }

  const courseWhere = scopeIds === null ? '' : 'WHERE id = ANY($1::text[])';
  const batchWhere =
    scopeIds === null
      ? `WHERE LOWER(COALESCE(status::text, 'active')) IN ('active', 'upcoming', 'live', 'ongoing')`
      : `WHERE course_id = ANY($1::text[]) AND LOWER(COALESCE(status::text, 'active')) IN ('active', 'upcoming', 'live', 'ongoing')`;
  const enrWhere =
    scopeIds === null
      ? `WHERE e.status::text = 'active'`
      : `WHERE e.course_id = ANY($1::text[]) AND e.status::text = 'active'`;
  const params = scopeIds === null ? [] : [scopeIds];

  const [courseCnt, batchCnt, enrAgg, recentRes] = await Promise.all([
    pool.query<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM public.courses ${courseWhere}`, params),
    pool.query<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM public.live_batches ${batchWhere}`, params),
    pool.query<{ students: number; avg_pct: string }>(
      `SELECT
         COUNT(DISTINCT e.student_id)::int AS students,
         COALESCE(ROUND(AVG(e.completion_percentage)), 0)::text AS avg_pct
       FROM public.enrollments e
       ${enrWhere}`,
      params
    ),
    pool.query<{
      id: string;
      course_id: string;
      course_title: string;
      student_name: string | null;
      completion_percentage: number;
      status: string;
      last_accessed_at: Date;
    }>(
      `SELECT
         e.id,
         e.course_id,
         c.title AS course_title,
         u.name AS student_name,
         COALESCE(e.completion_percentage, 0)::int AS completion_percentage,
         e.status::text AS status,
         e.last_accessed_at
       FROM public.enrollments e
       INNER JOIN public.courses c ON c.id = e.course_id
       LEFT JOIN public.users u ON u.id = e.student_id
       ${enrWhere}
       ORDER BY e.last_accessed_at DESC NULLS LAST
       LIMIT 8`,
      params
    ),
  ]);

  return {
    assignedCoursesCount: Number(courseCnt.rows[0]?.cnt || 0),
    activeBatchesCount: Number(batchCnt.rows[0]?.cnt || 0),
    enrolledStudentsCount: Number(enrAgg.rows[0]?.students || 0),
    averageCompletionPercent: Number(enrAgg.rows[0]?.avg_pct || 0),
    recentActivity: recentRes.rows.map((r) => ({
      id: r.id,
      courseId: r.course_id,
      courseTitle: r.course_title,
      studentName: r.student_name || 'Student',
      completionPercentage: Number(r.completion_percentage || 0),
      status: r.status,
      lastAccessedAt: r.last_accessed_at ? new Date(r.last_accessed_at).toISOString() : '',
    })),
  };
}

/**
 * Independently verifies batch ownership (batch.instructor_id = user.id OR course assigned).
 * Zero payment/auth/meeting-passcode fields returned.
 */
export async function getInstructorBatches(
  userId: string,
  role: UserRole,
  courseIdFilter?: string
): Promise<InstructorBatchRow[]> {
  const pool = getPool();
  if (!pool) return [];

  const scopeIds = await getScopedCourseIds(userId, role);
  if (scopeIds !== null && scopeIds.length === 0) {
    // Still allow batches directly assigned via live_batches.instructor_id
  }

  const conditions: string[] = [];
  const params: unknown[] = [];

  if (scopeIds !== null) {
    params.push(userId);
    const pUser = `$${params.length}`;
    if (scopeIds.length > 0) {
      params.push(scopeIds);
      conditions.push(`(b.instructor_id = ${pUser} OR b.course_id = ANY($${params.length}::text[]))`);
    } else {
      conditions.push(`b.instructor_id = ${pUser}`);
    }
  }

  if (courseIdFilter?.trim()) {
    params.push(courseIdFilter.trim());
    conditions.push(`b.course_id = $${params.length}`);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const batchRes = await pool.query<{
    id: string;
    batch_code: string | null;
    title: string;
    course_id: string;
    course_title: string | null;
    start_date: string | Date | null;
    end_date: string | Date | null;
    schedule_description: string | null;
    time_zone: string | null;
    status: string | null;
    enrolled_count: number | null;
    max_capacity: number | null;
  }>(
    `SELECT
       b.id, b.batch_code, b.title, b.course_id,
       COALESCE(c.title, b.course_title, 'Course') AS course_title,
       b.start_date, b.end_date, b.schedule_description, b.time_zone,
       COALESCE(b.status::text, 'active') AS status,
       COALESCE(b.enrolled_count, 0)::int AS enrolled_count,
       b.max_capacity
     FROM public.live_batches b
     LEFT JOIN public.courses c ON c.id = b.course_id
     ${whereSql}
     ORDER BY b.start_date ASC NULLS LAST`,
    params
  );

  if (batchRes.rows.length === 0) return [];

  const batchIds = batchRes.rows.map((b) => b.id);
  const rosterRes = await pool
    .query<{
      batch_id: string;
      student_id: string;
      student_name: string | null;
      status: string | null;
    }>(
      `SELECT be.batch_id, be.student_id, u.name AS student_name, be.status::text AS status
       FROM public.batch_enrollments be
       LEFT JOIN public.users u ON u.id = be.student_id
       WHERE be.batch_id = ANY($1::text[])
       ORDER BY u.name ASC NULLS LAST`,
      [batchIds]
    )
    .catch(() => ({ rows: [] as Array<{ batch_id: string; student_id: string; student_name: string | null; status: string | null }> }));

  const rosterMap = new Map<string, Array<{ studentId: string; studentName: string; status: string }>>();
  for (const r of rosterRes.rows) {
    const arr = rosterMap.get(r.batch_id) || [];
    arr.push({
      studentId: r.student_id,
      studentName: r.student_name || 'Student',
      status: r.status || 'active',
    });
    rosterMap.set(r.batch_id, arr);
  }

  return batchRes.rows.map((b) => ({
    id: b.id,
    batchCode: b.batch_code,
    title: b.title,
    courseId: b.course_id,
    courseTitle: b.course_title || 'Course',
    startDate: b.start_date ? String(b.start_date).slice(0, 10) : null,
    endDate: b.end_date ? String(b.end_date).slice(0, 10) : null,
    scheduleDescription: b.schedule_description,
    timeZone: b.time_zone,
    status: b.status || 'active',
    enrolledCount: Number(b.enrolled_count || 0),
    maxCapacity: b.max_capacity !== null ? Number(b.max_capacity) : null,
    roster: rosterMap.get(b.id) || [],
  }));
}

/**
 * Paginated student roster strictly scoped to courses assigned to the authenticated instructor.
 * Never returns student emails (minimizes PII exposure), orders, payments, refunds, or MFA fields.
 */
export async function getInstructorStudentsPage(
  userId: string,
  role: UserRole,
  filters: {
    search?: string;
    courseId?: string;
    status?: string;
    below80Only?: boolean;
    page?: number;
    pageSize?: number;
  }
): Promise<{
  items: InstructorStudentRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}> {
  const pool = getPool();
  const page = Math.max(1, Number(filters.page || 1) || 1);
  const pageSize = [10, 25, 50].includes(Number(filters.pageSize)) ? Number(filters.pageSize) : 25;

  if (!pool) return { items: [], total: 0, page, pageSize, totalPages: 1 };

  const scopeIds = await getScopedCourseIds(userId, role);
  if (scopeIds !== null && scopeIds.length === 0) {
    return { items: [], total: 0, page, pageSize, totalPages: 1 };
  }

  const conditions: string[] = [];
  const params: unknown[] = [];

  if (scopeIds !== null) {
    params.push(scopeIds);
    conditions.push(`e.course_id = ANY($${params.length}::text[])`);
  }
  if (filters.courseId?.trim()) {
    // Defense-in-depth: filter AND scopeIds both apply
    params.push(filters.courseId.trim());
    conditions.push(`e.course_id = $${params.length}`);
  }
  if (filters.status?.trim()) {
    params.push(filters.status.trim());
    conditions.push(`e.status::text = $${params.length}`);
  }
  if (filters.below80Only) {
    conditions.push(`COALESCE(e.completion_percentage, 0) < 80`);
  }
  if (filters.search?.trim()) {
    params.push(`%${filters.search.trim()}%`);
    conditions.push(`(COALESCE(u.name, '') ILIKE $${params.length} OR c.title ILIKE $${params.length})`);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const countRes = await pool.query<{ total: number }>(
    `SELECT COUNT(*)::int AS total
     FROM public.enrollments e
     INNER JOIN public.courses c ON c.id = e.course_id
     LEFT JOIN public.users u ON u.id = e.student_id
     ${whereSql}`,
    params
  );
  const total = Number(countRes.rows[0]?.total || 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const offset = (safePage - 1) * pageSize;

  const rowsRes = await pool.query<{
    id: string;
    student_id: string;
    student_name: string | null;
    course_id: string;
    course_title: string;
    batch_title: string | null;
    status: string;
    completion_percentage: number;
    last_accessed_at: Date | null;
  }>(
    `SELECT
       e.id, e.student_id, u.name AS student_name,
       e.course_id, c.title AS course_title,
       b.title AS batch_title,
       e.status::text AS status,
       COALESCE(e.completion_percentage, 0)::int AS completion_percentage,
       e.last_accessed_at
     FROM public.enrollments e
     INNER JOIN public.courses c ON c.id = e.course_id
     LEFT JOIN public.users u ON u.id = e.student_id
     LEFT JOIN public.live_batches b ON b.id = e.batch_id
     ${whereSql}
     ORDER BY e.last_accessed_at DESC NULLS LAST
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, pageSize, offset]
  );

  return {
    items: rowsRes.rows.map((r) => ({
      enrollmentId: r.id,
      studentId: r.student_id,
      studentName: r.student_name || 'Student',
      courseId: r.course_id,
      courseTitle: r.course_title,
      batchTitle: r.batch_title,
      status: r.status,
      completionPercentage: Number(r.completion_percentage || 0),
      lastAccessedAt: r.last_accessed_at ? new Date(r.last_accessed_at).toISOString() : null,
    })),
    total,
    page: safePage,
    pageSize,
    totalPages,
  };
}

/**
 * Full workspace snapshot for a single assigned course.
 * Caller MUST verify ownership via requireCourseOwnership(courseId) before calling.
 */
export async function getInstructorCourseWorkspace(
  userId: string,
  role: UserRole,
  courseId: string
): Promise<InstructorCourseWorkspace | null> {
  const pool = getPool();
  if (!pool) return null;

  const scopeIds = await getScopedCourseIds(userId, role);
  if (scopeIds !== null && !scopeIds.includes(courseId)) {
    throw new Error('FORBIDDEN: You do not have permission to access this course workspace.');
  }

  const courses = await getInstructorAssignedCourses(userId, role);
  const course = courses.find((c) => c.id === courseId);
  if (!course) return null;

  const [batches, sectionsRes, resourcesRes, studentsPage] = await Promise.all([
    getInstructorBatches(userId, role, courseId),
    pool
      .query<{
        id: string;
        title: string;
        display_order: number;
        is_published: boolean;
        lesson_count: number;
      }>(
        `SELECT
           s.id, s.title, s.display_order, COALESCE(s.is_published, false) AS is_published,
           (SELECT COUNT(*)::int FROM public.lessons l WHERE l.section_id = s.id) AS lesson_count
         FROM public.course_sections s
         WHERE s.course_id = $1
         ORDER BY s.display_order ASC`,
        [courseId]
      )
      .catch(() => ({ rows: [] })),
    pool
      .query<{
        id: string;
        lesson_id: string;
        title: string;
        file_extension: string;
        is_published: boolean;
      }>(
        `SELECT id, lesson_id, title, file_extension, COALESCE(is_published, false) AS is_published
         FROM public.lesson_resources
         WHERE course_id = $1
         ORDER BY created_at DESC`,
        [courseId]
      )
      .catch(() => ({ rows: [] })),
    getInstructorStudentsPage(userId, role, { courseId, page: 1, pageSize: 50 }),
  ]);

  const below80Count = studentsPage.items.filter(
    (s) => s.status === 'active' && s.completionPercentage < 80
  ).length;

  return {
    course,
    batches,
    sections: sectionsRes.rows.map((s) => ({
      id: s.id,
      title: s.title,
      displayOrder: Number(s.display_order || 0),
      isPublished: s.is_published,
      lessonCount: Number(s.lesson_count || 0),
    })),
    resources: resourcesRes.rows.map((r) => ({
      id: r.id,
      lessonId: r.lesson_id,
      title: r.title,
      fileExtension: r.file_extension,
      isPublished: r.is_published,
    })),
    students: studentsPage.items,
    below80Count,
  };
}
