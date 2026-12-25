import { getPool } from '@/lib/db/postgres';
import {
  DEFAULT_ENGAGEMENT_THRESHOLDS,
  EngagementSegment,
  EngagementThresholds,
  RiskIndicator,
  evaluateStudentEngagement,
  sanitizeThresholds,
} from './engagement-engine';

function requirePool() {
  const pool = getPool();
  if (!pool) {
    throw new Error('PostgreSQL connection pool is not configured.');
  }
  return pool;
}

export type FollowUpStatus = 'pending' | 'contacted' | 'resolved' | 'none';

export interface EngagementKpiSummary {
  totalActiveLearners: number;
  activeLast7Days: number;
  inactive7Days: number;
  inactive14Days: number;
  inactive30PlusDays: number;
  withIncompleteCourses: number;
  zeroProgressStudents: number;
  completedStudents: number;
  courseCompletionRate: number;
  totalEnrollments: number;
  completedEnrollments: number;
}

export interface EngagementCourseDetail {
  enrollmentId: string;
  courseId: string;
  courseTitle: string;
  status: string;
  progressPercentage: number;
  completedLessons: number;
  totalLessons: number;
  remainingLessons: number;
  enrolledAt: string;
  expiresAt: string | null;
  lastActivityAt: string | null;
}

export interface StudentEngagementRow {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  isActive: boolean;
  createdAt: string;
  activeEnrollments: number;
  totalEnrollments: number;
  avgProgress: number;
  completedLessons: number;
  totalLessons: number;
  remainingLessons: number;
  completedCourses: number;
  lastActivityAt: string | null;
  daysSinceActivity: number | null;
  soonestExpiryAt: string | null;
  daysUntilExpiry: number | null;
  segment: EngagementSegment;
  completionBucket: 'not_started' | 'in_progress' | 'close_to_completion' | 'completed';
  risks: RiskIndicator[];
  followUpStatus: FollowUpStatus;
  followUpDate: string | null;
  followUpNote: string | null;
  followUpAdminName: string | null;
  lastNotifiedAt: string | null;
  lastCampaignKey: string | null;
  courses: EngagementCourseDetail[];
}

export interface EngagementQueryParams {
  search?: string;
  activityPeriod?: 'all' | '7d' | '14d' | '30d' | '30d_plus' | 'unavailable';
  courseId?: string;
  segment?: 'all' | EngagementSegment;
  completionStatus?: 'all' | 'not_started' | 'in_progress' | 'close_to_completion' | 'completed';
  expiryFilter?: 'all' | 'expiring_soon' | 'expired' | 'no_expiry';
  followUpStatus?: 'all' | FollowUpStatus;
  progressRange?: 'all' | '0' | '1_25' | '26_74' | '75_99' | '100';
  sort?: 'risk_desc' | 'last_activity_asc' | 'progress_asc' | 'progress_desc' | 'name_asc';
  page?: number;
  pageSize?: number;
  thresholds?: Partial<EngagementThresholds>;
}

export async function getEngagementDashboardData(params: EngagementQueryParams = {}): Promise<{
  kpis: EngagementKpiSummary;
  rows: StudentEngagementRow[];
  totalFiltered: number;
  page: number;
  pageSize: number;
  totalPages: number;
  courses: Array<{ id: string; title: string }>;
  thresholds: EngagementThresholds;
  followUpMigrationPending: boolean;
}> {
  const pool = requirePool();
  const thresholds = sanitizeThresholds(params.thresholds);
  const pageSize = Math.min(50, Math.max(5, Number(params.pageSize || 15)));
  const requestedPage = Math.max(1, Number(params.page || 1));

  const [studentsRes, enrollmentsRes, coursesRes] = await Promise.all([
    pool.query<{
      id: string;
      name: string;
      email: string;
      phone: string | null;
      is_active: boolean;
      created_at: Date;
    }>(`
      SELECT u.id, u.name, u.email, COALESCE(u.phone, sp.phone) AS phone, u.is_active, u.created_at
      FROM public.users u
      LEFT JOIN public.student_profiles sp ON sp.user_id = u.id
      WHERE u.role = 'student'
      ORDER BY u.created_at DESC
    `),
    pool.query<{
      enrollment_id: string;
      student_id: string;
      course_id: string;
      course_title: string;
      status: string;
      enrolled_at: Date;
      expires_at: Date | null;
      last_accessed_at: Date | null;
      progress_percentage: number | null;
      completed_lessons_count: number | null;
      total_lessons_count: number | null;
      cp_updated_at: Date | null;
      is_completed: boolean | null;
      last_watched_at: Date | null;
    }>(`
      SELECT
        e.id AS enrollment_id,
        e.student_id,
        e.course_id,
        c.title AS course_title,
        e.status::text AS status,
        e.enrolled_at,
        e.expires_at,
        e.last_accessed_at,
        cp.progress_percentage,
        cp.completed_lessons_count,
        cp.total_lessons_count,
        cp.updated_at AS cp_updated_at,
        cp.is_completed,
        MAX(lp.last_watched_at) AS last_watched_at
      FROM public.enrollments e
      JOIN public.courses c ON c.id = e.course_id
      LEFT JOIN public.course_progress cp ON cp.student_id = e.student_id AND cp.course_id = e.course_id
      LEFT JOIN public.lesson_progress lp ON lp.student_id = e.student_id AND lp.course_id = e.course_id
      GROUP BY
        e.id, e.student_id, e.course_id, c.title, e.status, e.enrolled_at, e.expires_at, e.last_accessed_at,
        cp.progress_percentage, cp.completed_lessons_count, cp.total_lessons_count, cp.updated_at, cp.is_completed
      ORDER BY e.enrolled_at DESC
    `),
    pool.query<{ id: string; title: string }>('SELECT id, title FROM public.courses ORDER BY title ASC'),
  ]);

  let followUpMigrationPending = false;
  const followUpMap = new Map<
    string,
    { status: FollowUpStatus; followUpDate: string | null; note: string | null; adminName: string | null }
  >();
  try {
    const fuRes = await pool.query<{
      student_id: string;
      status: 'pending' | 'contacted' | 'resolved';
      follow_up_date: Date | null;
      note: string | null;
      admin_name: string | null;
    }>(`
      SELECT sf.student_id, sf.status, sf.follow_up_date, sf.note, u.name AS admin_name
      FROM public.student_followups sf
      LEFT JOIN public.users u ON u.id = COALESCE(sf.assigned_admin_id, sf.updated_by)
    `);
    for (const r of fuRes.rows) {
      followUpMap.set(r.student_id, {
        status: r.status,
        followUpDate: r.follow_up_date ? new Date(r.follow_up_date).toISOString() : null,
        note: r.note,
        adminName: r.admin_name,
      });
    }
  } catch (err: unknown) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
    if (code === '42P01') followUpMigrationPending = true;
    else throw err;
  }

  const lastNotifMap = new Map<string, { sentAt: string; campaignKey: string }>();
  try {
    const notifRes = await pool.query<{
      student_id: string;
      campaign_key: string;
      sent_at: Date;
    }>(`
      SELECT DISTINCT ON (student_id) student_id, campaign_key, sent_at
      FROM public.engagement_notification_logs
      WHERE status = 'accepted'
      ORDER BY student_id, sent_at DESC
    `);
    for (const r of notifRes.rows) {
      lastNotifMap.set(r.student_id, {
        sentAt: new Date(r.sent_at).toISOString(),
        campaignKey: r.campaign_key,
      });
    }
  } catch (err: unknown) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
    if (code !== '42P01') throw err;
  }

  const enrollmentsByStudent = new Map<string, typeof enrollmentsRes.rows>();
  for (const row of enrollmentsRes.rows) {
    const arr = enrollmentsByStudent.get(row.student_id) || [];
    arr.push(row);
    enrollmentsByStudent.set(row.student_id, arr);
  }

  const nowMs = Date.now();
  let totalActiveLearners = 0;
  let activeLast7Days = 0;
  let inactive7Days = 0;
  let inactive14Days = 0;
  let inactive30PlusDays = 0;
  let withIncompleteCourses = 0;
  let zeroProgressStudents = 0;
  let completedStudents = 0;
  let totalEnrollmentsAll = 0;
  let completedEnrollmentsAll = 0;

  const evaluated: StudentEngagementRow[] = studentsRes.rows.map((s) => {
    const enrs = enrollmentsByStudent.get(s.id) || [];
    const activeEnrs = enrs.filter((e) => e.status === 'active');

    let earliestEnrolledAt: Date | null = null;
    let soonestExpiryAt: Date | null = null;
    let lastActivityAt: Date | null = null;
    let progressSum = 0;
    let completedLessons = 0;
    let totalLessons = 0;
    let completedCourses = 0;
    let zeroProgressActiveCount = 0;
    let incompleteActiveCount = 0;

    const courseDetails: EngagementCourseDetail[] = enrs.map((e) => {
      totalEnrollmentsAll++;
      const pct = Math.max(0, Math.min(100, Number(e.progress_percentage ?? 0)));
      const compLessons = Number(e.completed_lessons_count ?? 0);
      const totLessons = Number(e.total_lessons_count ?? 0);
      const isDone = Boolean(e.is_completed) || pct >= 100 || e.status === 'completed';

      if (isDone) {
        completedCourses++;
        completedEnrollmentsAll++;
      } else if (e.status === 'active') {
        incompleteActiveCount++;
        if (pct === 0) zeroProgressActiveCount++;
      }

      progressSum += pct;
      completedLessons += compLessons;
      totalLessons += totLessons;

      const enrDate = new Date(e.enrolled_at);
      if (!earliestEnrolledAt || enrDate < earliestEnrolledAt) earliestEnrolledAt = enrDate;

      if (e.expires_at && e.status === 'active') {
        const exp = new Date(e.expires_at);
        if (!soonestExpiryAt || exp < soonestExpiryAt) soonestExpiryAt = exp;
      }

      const courseActivityCandidates = [e.last_watched_at, e.cp_updated_at, e.last_accessed_at]
        .filter((d): d is Date => d !== null)
        .map((d) => new Date(d));
      const courseLastActivity =
        courseActivityCandidates.length > 0
          ? new Date(Math.max(...courseActivityCandidates.map((d) => d.getTime())))
          : null;

      if (courseLastActivity && (!lastActivityAt || courseLastActivity > lastActivityAt)) {
        lastActivityAt = courseLastActivity;
      }

      return {
        enrollmentId: e.enrollment_id,
        courseId: e.course_id,
        courseTitle: e.course_title,
        status: e.status,
        progressPercentage: pct,
        completedLessons: compLessons,
        totalLessons: totLessons,
        remainingLessons: Math.max(0, totLessons - compLessons),
        enrolledAt: enrDate.toISOString(),
        expiresAt: e.expires_at ? new Date(e.expires_at).toISOString() : null,
        lastActivityAt: courseLastActivity ? courseLastActivity.toISOString() : null,
      };
    });

    const avgProgress = enrs.length > 0 ? Math.round(progressSum / enrs.length) : 0;
    const evaluation = evaluateStudentEngagement({
      lastActivityAt,
      earliestEnrolledAt,
      activeEnrollments: activeEnrs.length,
      completedCourses,
      avgProgress,
      zeroProgressActiveCount,
      incompleteActiveCount,
      soonestExpiryAt,
      nowMs,
      thresholds,
    });

    if (s.is_active && activeEnrs.length > 0) totalActiveLearners++;
    if (evaluation.daysSinceActivity !== null) {
      if (evaluation.daysSinceActivity <= 7) activeLast7Days++;
      else if (evaluation.daysSinceActivity <= 14) inactive7Days++;
      else if (evaluation.daysSinceActivity <= 30) inactive14Days++;
      else inactive30PlusDays++;
    }
    if (incompleteActiveCount > 0) withIncompleteCourses++;
    if (enrs.length > 0 && avgProgress === 0) zeroProgressStudents++;
    if (completedCourses > 0) completedStudents++;

    const fu = followUpMap.get(s.id);
    const notif = lastNotifMap.get(s.id);

    return {
      id: s.id,
      name: s.name,
      email: s.email,
      phone: s.phone,
      isActive: Boolean(s.is_active),
      createdAt: new Date(s.created_at).toISOString(),
      activeEnrollments: activeEnrs.length,
      totalEnrollments: enrs.length,
      avgProgress,
      completedLessons,
      totalLessons,
      remainingLessons: Math.max(0, totalLessons - completedLessons),
      completedCourses,
      lastActivityAt: (lastActivityAt as Date | null)?.toISOString() ?? null,
      daysSinceActivity: evaluation.daysSinceActivity,
      soonestExpiryAt: (soonestExpiryAt as Date | null)?.toISOString() ?? null,
      daysUntilExpiry: evaluation.daysUntilExpiry,
      segment: evaluation.segment,
      completionBucket: evaluation.completionBucket,
      risks: evaluation.risks,
      followUpStatus: fu?.status || 'none',
      followUpDate: fu?.followUpDate || null,
      followUpNote: fu?.note || null,
      followUpAdminName: fu?.adminName || null,
      lastNotifiedAt: notif?.sentAt || null,
      lastCampaignKey: notif?.campaignKey || null,
      courses: courseDetails,
    };
  });

  const searchQ = (params.search || '').trim().toLowerCase();
  const filtered = evaluated.filter((r) => {
    if (searchQ) {
      const hay = `${r.name} ${r.email} ${r.phone || ''}`.toLowerCase();
      if (!hay.includes(searchQ)) return false;
    }
    if (params.courseId && params.courseId !== 'all') {
      if (!r.courses.some((c) => c.courseId === params.courseId)) return false;
    }
    if (params.segment && params.segment !== 'all') {
      if (r.segment !== params.segment) return false;
    }
    if (params.activityPeriod && params.activityPeriod !== 'all') {
      if (params.activityPeriod === 'unavailable' && r.daysSinceActivity !== null) return false;
      if (params.activityPeriod === '7d' && (r.daysSinceActivity === null || r.daysSinceActivity > 7))
        return false;
      if (
        params.activityPeriod === '14d' &&
        (r.daysSinceActivity === null || r.daysSinceActivity < 8 || r.daysSinceActivity > 14)
      )
        return false;
      if (
        params.activityPeriod === '30d' &&
        (r.daysSinceActivity === null || r.daysSinceActivity < 15 || r.daysSinceActivity > 30)
      )
        return false;
      if (
        params.activityPeriod === '30d_plus' &&
        (r.daysSinceActivity === null || r.daysSinceActivity <= 30)
      )
        return false;
    }
    if (params.completionStatus && params.completionStatus !== 'all') {
      if (r.completionBucket !== params.completionStatus) return false;
    }
    if (params.expiryFilter && params.expiryFilter !== 'all') {
      if (
        params.expiryFilter === 'expiring_soon' &&
        (r.daysUntilExpiry === null || r.daysUntilExpiry < 0 || r.daysUntilExpiry > thresholds.expiryWarningDays)
      )
        return false;
      if (params.expiryFilter === 'expired' && (r.daysUntilExpiry === null || r.daysUntilExpiry >= 0))
        return false;
      if (params.expiryFilter === 'no_expiry' && r.soonestExpiryAt !== null) return false;
    }
    if (params.followUpStatus && params.followUpStatus !== 'all') {
      if (r.followUpStatus !== params.followUpStatus) return false;
    }
    if (params.progressRange && params.progressRange !== 'all') {
      if (params.progressRange === '0' && r.avgProgress !== 0) return false;
      if (params.progressRange === '1_25' && (r.avgProgress < 1 || r.avgProgress > 25)) return false;
      if (params.progressRange === '26_74' && (r.avgProgress < 26 || r.avgProgress > 74)) return false;
      if (params.progressRange === '75_99' && (r.avgProgress < 75 || r.avgProgress > 99)) return false;
      if (params.progressRange === '100' && r.avgProgress < 100) return false;
    }
    return true;
  });

  const sortBy = params.sort || 'risk_desc';
  filtered.sort((a, b) => {
    if (sortBy === 'name_asc') return a.name.localeCompare(b.name);
    if (sortBy === 'progress_asc') return a.avgProgress - b.avgProgress;
    if (sortBy === 'progress_desc') return b.avgProgress - a.avgProgress;
    if (sortBy === 'last_activity_asc') {
      const ta = a.lastActivityAt ? new Date(a.lastActivityAt).getTime() : Number.MAX_SAFE_INTEGER;
      const tb = b.lastActivityAt ? new Date(b.lastActivityAt).getTime() : Number.MAX_SAFE_INTEGER;
      return ta - tb;
    }
    // risk_desc
    if (b.risks.length !== a.risks.length) return b.risks.length - a.risks.length;
    return a.avgProgress - b.avgProgress;
  });

  const totalFiltered = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize));
  const page = Math.min(requestedPage, totalPages);
  const offset = (page - 1) * pageSize;

  return {
    kpis: {
      totalActiveLearners,
      activeLast7Days,
      inactive7Days,
      inactive14Days,
      inactive30PlusDays,
      withIncompleteCourses,
      zeroProgressStudents,
      completedStudents,
      courseCompletionRate:
        totalEnrollmentsAll > 0
          ? Math.round((completedEnrollmentsAll / totalEnrollmentsAll) * 100)
          : 0,
      totalEnrollments: totalEnrollmentsAll,
      completedEnrollments: completedEnrollmentsAll,
    },
    rows: filtered.slice(offset, offset + pageSize),
    totalFiltered,
    page,
    pageSize,
    totalPages,
    courses: coursesRes.rows,
    thresholds,
    followUpMigrationPending,
  };
}

export interface Student360EngagementSummary {
  segment: EngagementSegment;
  daysSinceActivity: number | null;
  lastActivityAt: string | null;
  avgProgress: number;
  risks: RiskIndicator[];
  followUp: {
    status: FollowUpStatus;
    followUpDate: string | null;
    note: string | null;
    adminName: string | null;
  };
  followUpMigrationPending: boolean;
  recentNotifications: Array<{
    id: string;
    campaignKey: string;
    subject: string;
    status: string;
    sentAt: string;
  }>;
}

export async function getStudentEngagementFor360(
  studentId: string
): Promise<Student360EngagementSummary | null> {
  const pool = requirePool();

  const [userRes, enrRes] = await Promise.all([
    pool.query<{ id: string }>(
      `SELECT u.id FROM public.users u WHERE u.id = $1 AND u.role = 'student' LIMIT 1`,
      [studentId]
    ),
    pool.query<{
      status: string;
      enrolled_at: Date;
      expires_at: Date | null;
      last_accessed_at: Date | null;
      progress_percentage: number | null;
      cp_updated_at: Date | null;
      is_completed: boolean | null;
      last_watched_at: Date | null;
    }>(
      `SELECT
         e.status::text AS status,
         e.enrolled_at,
         e.expires_at,
         e.last_accessed_at,
         cp.progress_percentage,
         cp.updated_at AS cp_updated_at,
         cp.is_completed,
         MAX(lp.last_watched_at) AS last_watched_at
       FROM public.enrollments e
       LEFT JOIN public.course_progress cp
         ON cp.student_id = e.student_id AND cp.course_id = e.course_id
       LEFT JOIN public.lesson_progress lp
         ON lp.student_id = e.student_id AND lp.course_id = e.course_id
       WHERE e.student_id = $1
       GROUP BY
         e.id, e.status, e.enrolled_at, e.expires_at, e.last_accessed_at,
         cp.progress_percentage, cp.updated_at, cp.is_completed`,
      [studentId]
    ),
  ]);

  if (userRes.rows.length === 0) return null;

  let earliestEnrolledAt: Date | null = null;
  let soonestExpiryAt: Date | null = null;
  let lastActivityAt: Date | null = null;
  let progressSum = 0;
  let completedCourses = 0;
  let zeroProgressActiveCount = 0;
  let incompleteActiveCount = 0;
  let activeEnrollments = 0;

  for (const e of enrRes.rows) {
    const pct = Math.max(0, Math.min(100, Number(e.progress_percentage ?? 0)));
    const isDone = Boolean(e.is_completed) || pct >= 100 || e.status === 'completed';

    if (e.status === 'active') activeEnrollments++;
    if (isDone) {
      completedCourses++;
    } else if (e.status === 'active') {
      incompleteActiveCount++;
      if (pct === 0) zeroProgressActiveCount++;
    }

    progressSum += pct;
    const enrDate = new Date(e.enrolled_at);
    if (!earliestEnrolledAt || enrDate < earliestEnrolledAt) earliestEnrolledAt = enrDate;

    if (e.expires_at && e.status === 'active') {
      const exp = new Date(e.expires_at);
      if (!soonestExpiryAt || exp < soonestExpiryAt) soonestExpiryAt = exp;
    }

    const candidates = [e.last_watched_at, e.cp_updated_at, e.last_accessed_at]
      .filter((d): d is Date => d !== null)
      .map((d) => new Date(d));
    if (candidates.length > 0) {
      const latest = new Date(Math.max(...candidates.map((d) => d.getTime())));
      if (!lastActivityAt || latest > lastActivityAt) lastActivityAt = latest;
    }
  }

  const avgProgress = enrRes.rows.length > 0 ? Math.round(progressSum / enrRes.rows.length) : 0;
  const evaluation = evaluateStudentEngagement({
    lastActivityAt,
    earliestEnrolledAt,
    activeEnrollments,
    completedCourses,
    avgProgress,
    zeroProgressActiveCount,
    incompleteActiveCount,
    soonestExpiryAt,
    thresholds: DEFAULT_ENGAGEMENT_THRESHOLDS,
  });

  let followUpMigrationPending = false;
  let followUp: Student360EngagementSummary['followUp'] = {
    status: 'none',
    followUpDate: null,
    note: null,
    adminName: null,
  };

  try {
    const fuRes = await pool.query<{
      status: 'pending' | 'contacted' | 'resolved';
      follow_up_date: Date | null;
      note: string | null;
      admin_name: string | null;
    }>(
      `SELECT sf.status, sf.follow_up_date, sf.note, u.name AS admin_name
       FROM public.student_followups sf
       LEFT JOIN public.users u ON u.id = COALESCE(sf.assigned_admin_id, sf.updated_by)
       WHERE sf.student_id = $1
       LIMIT 1`,
      [studentId]
    );
    if (fuRes.rows[0]) {
      followUp = {
        status: fuRes.rows[0].status,
        followUpDate: fuRes.rows[0].follow_up_date
          ? new Date(fuRes.rows[0].follow_up_date).toISOString()
          : null,
        note: fuRes.rows[0].note,
        adminName: fuRes.rows[0].admin_name,
      };
    }
  } catch (err: unknown) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
    if (code === '42P01') followUpMigrationPending = true;
    else throw err;
  }

  let recentNotifications: Student360EngagementSummary['recentNotifications'] = [];
  try {
    const notifRes = await pool.query<{
      id: string;
      campaign_key: string;
      subject: string;
      status: string;
      sent_at: Date;
    }>(
      `SELECT id, campaign_key, subject, status, sent_at
       FROM public.engagement_notification_logs
       WHERE student_id = $1
       ORDER BY sent_at DESC
       LIMIT 10`,
      [studentId]
    );
    recentNotifications = notifRes.rows.map((n) => ({
      id: n.id,
      campaignKey: n.campaign_key,
      subject: n.subject,
      status: n.status,
      sentAt: new Date(n.sent_at).toISOString(),
    }));
  } catch (err: unknown) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
    if (code !== '42P01') throw err;
  }

  return {
    segment: evaluation.segment,
    daysSinceActivity: evaluation.daysSinceActivity,
    lastActivityAt: lastActivityAt ? lastActivityAt.toISOString() : null,
    avgProgress,
    risks: evaluation.risks,
    followUp,
    followUpMigrationPending,
    recentNotifications,
  };
}
