export type CourseLifecycleState =
  | 'NOT_STARTED'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'CERTIFICATE_PENDING'
  | 'CERTIFICATE_ISSUED';

export interface CourseLifecycleInput {
  totalRequiredLessons: number;
  completedRequiredLessons: number;
  courseProgressIsCompleted?: boolean;
  enrollmentStatus: string;
  enrollmentExpiresAt?: string | null;
  courseCertificateEligible: boolean;
  hasActiveIssuedCertificate: boolean;
  hasRevokedCertificate?: boolean;
  lifecycleMigrationReady: boolean;
  nowMs?: number;
}

export interface DerivedCourseLifecycle {
  state: CourseLifecycleState;
  isCourseCompleted: boolean;
  isEnrollmentValid: boolean;
  completedRequiredLessons: number;
  totalRequiredLessons: number;
  progressPercentage: number;
  ctaLabel: 'Start Learning' | 'Continue Learning' | 'View Completed Course';
  pendingReason?: string;
}

export function deriveCourseLifecycleState(
  input: CourseLifecycleInput
): DerivedCourseLifecycle {
  const totalRequiredLessons = Math.max(0, input.totalRequiredLessons || 0);
  const completedRequiredLessons = Math.max(
    0,
    Math.min(totalRequiredLessons || Number.MAX_SAFE_INTEGER, input.completedRequiredLessons || 0)
  );
  const progressPercentage =
    totalRequiredLessons > 0
      ? Math.min(100, Math.round((completedRequiredLessons / totalRequiredLessons) * 100))
      : input.courseProgressIsCompleted
        ? 100
        : 0;

  const isCourseCompleted =
    (totalRequiredLessons > 0 && completedRequiredLessons >= totalRequiredLessons) ||
    Boolean(input.courseProgressIsCompleted);

  const now = input.nowMs ?? Date.now();
  const notExpired =
    !input.enrollmentExpiresAt || new Date(input.enrollmentExpiresAt).getTime() > now;
  const isEnrollmentValid =
    (input.enrollmentStatus === 'active' || input.enrollmentStatus === 'completed') && notExpired;

  let state: CourseLifecycleState;
  let pendingReason: string | undefined;

  if (input.hasActiveIssuedCertificate) {
    state = 'CERTIFICATE_ISSUED';
  } else if (isCourseCompleted) {
    if (isEnrollmentValid && input.courseCertificateEligible) {
      state = 'CERTIFICATE_PENDING';
      pendingReason = !input.lifecycleMigrationReady
        ? 'Course completed — certificate issuance is awaiting administrator schema configuration.'
        : input.hasRevokedCertificate
          ? 'Course completed — previous certificate was revoked; contact administrator for reissue review.'
          : 'Course completed — certificate issuance is pending administrator processing.';
    } else {
      state = 'COMPLETED';
    }
  } else if (completedRequiredLessons > 0 || progressPercentage > 0) {
    state = 'IN_PROGRESS';
  } else {
    state = 'NOT_STARTED';
  }

  const ctaLabel =
    state === 'NOT_STARTED'
      ? 'Start Learning'
      : state === 'IN_PROGRESS'
        ? 'Continue Learning'
        : 'View Completed Course';

  return {
    state,
    isCourseCompleted,
    isEnrollmentValid,
    completedRequiredLessons,
    totalRequiredLessons,
    progressPercentage: isCourseCompleted ? 100 : progressPercentage,
    ctaLabel,
    pendingReason,
  };
}

export interface StudentCourseLifecycleRecord {
  courseId: string;
  courseTitle: string;
  enrollmentId: string;
  lifecycle: DerivedCourseLifecycle;
}

/**
 * Authoritative server-side lifecycle derivation for all enrolled courses of a student.
 * Never trusts client-supplied progress or status.
 */
export async function getStudentCourseLifecycles(
  studentId: string
): Promise<{
  lifecycleMigrationReady: boolean;
  byCourseId: Record<string, StudentCourseLifecycleRecord>;
  pendingCertificates: StudentCourseLifecycleRecord[];
}> {
  const { getPool } = await import('@/lib/db/postgres');
  const pool = getPool();
  if (!pool) {
    return { lifecycleMigrationReady: false, byCourseId: {}, pendingCertificates: [] };
  }

  let lifecycleMigrationReady = true;
  let certRows: Array<{ course_id: string; status: string }> = [];
  try {
    const certRes = await pool.query<{ course_id: string; status: string }>(
      `SELECT course_id, status FROM public.certificates WHERE student_id = $1 AND issuance_mode IS NOT NULL`,
      [studentId]
    );
    certRows = certRes.rows;
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    if (code === '42703') {
      lifecycleMigrationReady = false;
      const baseCertRes = await pool.query<{ course_id: string; status: string }>(
        `SELECT course_id, status FROM public.certificates WHERE student_id = $1`,
        [studentId]
      );
      certRows = baseCertRes.rows;
    } else if (code === '42P01') {
      lifecycleMigrationReady = false;
      certRows = [];
    } else {
      throw err;
    }
  }

  const enrRes = await pool.query<{
    enrollment_id: string;
    course_id: string;
    course_title: string;
    certificate_eligible: boolean;
    enrollment_status: string;
    expires_at: Date | null;
    cp_completed: boolean | null;
    req_total: string;
    all_total: string;
    req_done: string;
    all_done: string;
  }>(
    `SELECT
       e.id AS enrollment_id,
       e.course_id,
       c.title AS course_title,
       c.certificate_eligible,
       e.status::text AS enrollment_status,
       e.expires_at,
       cp.is_completed AS cp_completed,
       (SELECT COUNT(*)::text FROM public.lessons l WHERE l.course_id = e.course_id AND COALESCE(l.is_required, TRUE) = TRUE) AS req_total,
       (SELECT COUNT(*)::text FROM public.lessons l WHERE l.course_id = e.course_id) AS all_total,
       (SELECT COUNT(*)::text FROM public.lesson_progress lp JOIN public.lessons l ON l.id = lp.lesson_id WHERE lp.student_id = e.student_id AND lp.course_id = e.course_id AND lp.is_completed = TRUE AND COALESCE(l.is_required, TRUE) = TRUE) AS req_done,
       (SELECT COUNT(*)::text FROM public.lesson_progress lp WHERE lp.student_id = e.student_id AND lp.course_id = e.course_id AND lp.is_completed = TRUE) AS all_done
     FROM public.enrollments e
     JOIN public.courses c ON c.id = e.course_id
     LEFT JOIN public.course_progress cp ON cp.student_id = e.student_id AND cp.course_id = e.course_id
     WHERE e.student_id = $1
     ORDER BY e.enrolled_at DESC`,
    [studentId]
  );

  const byCourseId: Record<string, StudentCourseLifecycleRecord> = {};
  const pendingCertificates: StudentCourseLifecycleRecord[] = [];

  for (const r of enrRes.rows) {
    if (byCourseId[r.course_id]) continue;
    const reqTotal = Number(r.req_total || 0);
    const useReq = reqTotal > 0;
    const totalRequiredLessons = useReq ? reqTotal : Number(r.all_total || 0);
    const completedRequiredLessons = useReq ? Number(r.req_done || 0) : Number(r.all_done || 0);

    const courseCerts = certRows.filter((c) => c.course_id === r.course_id);
    const hasActiveIssuedCertificate = courseCerts.some((c) => c.status === 'issued');
    const hasRevokedCertificate = courseCerts.some((c) => c.status === 'revoked');

    const lifecycle = deriveCourseLifecycleState({
      totalRequiredLessons,
      completedRequiredLessons,
      courseProgressIsCompleted: Boolean(r.cp_completed),
      enrollmentStatus: r.enrollment_status,
      enrollmentExpiresAt: r.expires_at ? new Date(r.expires_at).toISOString() : null,
      courseCertificateEligible: r.certificate_eligible !== false,
      hasActiveIssuedCertificate,
      hasRevokedCertificate,
      lifecycleMigrationReady,
    });

    const record: StudentCourseLifecycleRecord = {
      courseId: r.course_id,
      courseTitle: r.course_title,
      enrollmentId: r.enrollment_id,
      lifecycle,
    };
    byCourseId[r.course_id] = record;
    if (lifecycle.state === 'CERTIFICATE_PENDING') {
      pendingCertificates.push(record);
    }
  }

  return { lifecycleMigrationReady, byCourseId, pendingCertificates };
}
