import { getPool } from '@/lib/db/postgres';
import { getApprovedCourseSpec } from '@/lib/catalog/approved-courses';

export interface PublicPlacementProfile {
  id: string;
  candidateName: string;
  candidateImageUrl: string;
  candidateLocation: string | null;
  companyName: string;
  companyLogoUrl: string | null;
  jobTitle: string;
  employmentType: string | null;
  courseId: string;
  courseTitle: string;
  placementDate: string;
  placementYear: number;
  testimonial: string | null;
  linkedinUrl: string | null;
  isFeatured: boolean;
}

export interface AdminPlacementProfile extends PublicPlacementProfile {
  courseCompletionDate: string | null;
  displayOrder: number;
  consentConfirmed: boolean;
  consentRecordedAt: string | null;
  status: 'draft' | 'published';
  createdAt: string;
  updatedAt: string;
}

export interface PlacementCourseOption {
  id: string;
  title: string;
}

function isUndefinedTableError(err: unknown): boolean {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';
  return code === '42P01';
}

function toIsoDate(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  return String(val).slice(0, 10);
}

export async function getPublishedPlacements(
  limit = 8,
  offset = 0
): Promise<{ items: PublicPlacementProfile[]; total: number; migrationPending?: boolean }> {
  const pool = getPool();
  if (!pool) return { items: [], total: 0 };

  const safeLimit = Math.min(Math.max(1, Math.trunc(limit)), 50);
  const safeOffset = Math.max(0, Math.trunc(offset));

  try {
    const [rowsRes, countRes] = await Promise.all([
      pool.query<{
        id: string;
        candidate_name: string;
        candidate_image_url: string;
        candidate_location: string | null;
        company_name: string;
        company_logo_url: string | null;
        job_title: string;
        employment_type: string | null;
        course_id: string;
        course_title: string;
        placement_date: Date | string;
        placement_year: number;
        testimonial: string | null;
        linkedin_url: string | null;
        is_featured: boolean;
      }>(
        `SELECT p.id,
                p.candidate_name,
                p.candidate_image_url,
                p.candidate_location,
                p.company_name,
                p.company_logo_url,
                p.job_title,
                p.employment_type,
                p.course_id,
                c.title AS course_title,
                p.placement_date,
                p.placement_year,
                p.testimonial,
                p.linkedin_url,
                p.is_featured
         FROM public.placement_profiles p
         JOIN public.courses c ON c.id = p.course_id
         WHERE p.status = 'published'
           AND p.consent_confirmed = TRUE
           AND p.consent_recorded_at IS NOT NULL
           AND TRIM(p.candidate_name) <> ''
           AND TRIM(p.job_title) <> ''
           AND TRIM(p.company_name) <> ''
         ORDER BY p.is_featured DESC, p.placement_date DESC, p.display_order ASC, p.created_at DESC
         LIMIT $1 OFFSET $2`,
        [safeLimit, safeOffset]
      ),
      pool.query<{ total: number }>(
        `SELECT COUNT(*)::int AS total
         FROM public.placement_profiles
         WHERE status = 'published'
           AND consent_confirmed = TRUE
           AND consent_recorded_at IS NOT NULL
           AND TRIM(candidate_name) <> ''
           AND TRIM(job_title) <> ''
           AND TRIM(company_name) <> ''`
      ),
    ]);

    return {
      items: rowsRes.rows.map((r) => ({
        id: r.id,
        candidateName: r.candidate_name,
        candidateImageUrl: r.candidate_image_url,
        candidateLocation: r.candidate_location,
        companyName: r.company_name,
        companyLogoUrl: r.company_logo_url,
        jobTitle: r.job_title,
        employmentType: r.employment_type,
        courseId: r.course_id,
        courseTitle: getApprovedCourseSpec({ id: r.course_id })?.title || r.course_title,
        placementDate: toIsoDate(r.placement_date) || '',
        placementYear: Number(r.placement_year),
        testimonial: r.testimonial,
        linkedinUrl: r.linkedin_url,
        isFeatured: r.is_featured,
      })),
      total: Number(countRes.rows[0]?.total || 0),
    };
  } catch (err) {
    if (isUndefinedTableError(err)) {
      return { items: [], total: 0, migrationPending: true };
    }
    throw err;
  }
}

export async function getAdminPlacementsData(): Promise<{
  profiles: AdminPlacementProfile[];
  courses: PlacementCourseOption[];
  counts: { total: number; published: number; draft: number };
  migrationPending: boolean;
}> {
  const pool = getPool();
  if (!pool) {
    throw new Error('PostgreSQL connection pool is not configured.');
  }

  const coursesRes = await pool.query<{ id: string; title: string }>(
    `SELECT id, title FROM public.courses ORDER BY display_order ASC, title ASC`
  );
  const courses = coursesRes.rows.map((c) => ({ id: c.id, title: c.title }));

  try {
    const res = await pool.query<{
      id: string;
      candidate_name: string;
      candidate_image_url: string;
      candidate_location: string | null;
      company_name: string;
      company_logo_url: string | null;
      job_title: string;
      employment_type: string | null;
      course_id: string;
      course_title: string;
      placement_date: Date | string;
      placement_year: number;
      course_completion_date: Date | string | null;
      testimonial: string | null;
      linkedin_url: string | null;
      is_featured: boolean;
      display_order: number;
      consent_confirmed: boolean;
      consent_recorded_at: Date | null;
      status: 'draft' | 'published';
      created_at: Date;
      updated_at: Date;
    }>(
      `SELECT p.id,
              p.candidate_name,
              p.candidate_image_url,
              p.candidate_location,
              p.company_name,
              p.company_logo_url,
              p.job_title,
              p.employment_type,
              p.course_id,
              c.title AS course_title,
              p.placement_date,
              p.placement_year,
              p.course_completion_date,
              p.testimonial,
              p.linkedin_url,
              p.is_featured,
              p.display_order,
              p.consent_confirmed,
              p.consent_recorded_at,
              p.status,
              p.created_at,
              p.updated_at
       FROM public.placement_profiles p
       JOIN public.courses c ON c.id = p.course_id
       ORDER BY p.placement_date DESC, p.display_order ASC, p.created_at DESC`
    );

    const profiles: AdminPlacementProfile[] = res.rows.map((r) => ({
      id: r.id,
      candidateName: r.candidate_name,
      candidateImageUrl: r.candidate_image_url,
      candidateLocation: r.candidate_location,
      companyName: r.company_name,
      companyLogoUrl: r.company_logo_url,
      jobTitle: r.job_title,
      employmentType: r.employment_type,
      courseId: r.course_id,
      courseTitle: r.course_title,
      placementDate: toIsoDate(r.placement_date) || '',
      placementYear: Number(r.placement_year),
      courseCompletionDate: toIsoDate(r.course_completion_date),
      testimonial: r.testimonial,
      linkedinUrl: r.linkedin_url,
      isFeatured: r.is_featured,
      displayOrder: Number(r.display_order),
      consentConfirmed: Boolean(r.consent_confirmed),
      consentRecordedAt: r.consent_recorded_at ? new Date(r.consent_recorded_at).toISOString() : null,
      status: r.status,
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
    }));

    const published = profiles.filter((p) => p.status === 'published').length;
    const draft = profiles.filter((p) => p.status === 'draft').length;

    return {
      profiles,
      courses,
      counts: { total: profiles.length, published, draft },
      migrationPending: false,
    };
  } catch (err) {
    if (isUndefinedTableError(err)) {
      return {
        profiles: [],
        courses,
        counts: { total: 0, published: 0, draft: 0 },
        migrationPending: true,
      };
    }
    throw err;
  }
}
