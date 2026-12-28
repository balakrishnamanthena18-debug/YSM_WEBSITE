import { getPool } from '@/lib/db/postgres';
import { filterAndOrderApprovedCourses } from '@/lib/catalog/approved-courses';
import type { CourseDeliveryType, CourseStatus } from '@/lib/db/schema';

export interface GrantEnrollmentCourseOption {
  id: string;
  slug: string;
  title: string;
  deliveryType: CourseDeliveryType;
  supportsELearning: boolean;
  supportsLiveTraining: boolean;
}

export interface GrantEnrollmentBatchOption {
  id: string;
  courseId: string;
  batchCode: string;
  title: string;
  instructorName: string;
  scheduleDescription: string;
  maxCapacity: number;
  enrolledCount: number;
  availableSeats: number | null;
  status: string;
}

export async function getGrantEnrollmentCatalogData(): Promise<{
  courses: GrantEnrollmentCourseOption[];
  batches: GrantEnrollmentBatchOption[];
}> {
  const pool = getPool();
  if (!pool) return { courses: [], batches: [] };

  const [coursesRes, batchesRes] = await Promise.all([
    pool.query<{
      id: string;
      slug: string;
      title: string;
      delivery_type: CourseDeliveryType;
      supports_e_learning: boolean | null;
      supports_live_training: boolean | null;
      is_published: boolean;
      status: CourseStatus;
      display_order: number;
    }>(
      `SELECT id, slug, title, delivery_type::text AS delivery_type,
              supports_e_learning, supports_live_training,
              is_published, status::text AS status, display_order
       FROM public.courses
       WHERE is_published = TRUE
         AND status != 'archived'
       ORDER BY display_order ASC, id ASC`
    ),
    pool.query<{
      id: string;
      course_id: string;
      batch_code: string;
      title: string;
      instructor_name: string | null;
      schedule_description: string | null;
      max_capacity: number | null;
      status: string;
      enrolled_count: number;
    }>(
      `SELECT b.id,
              b.course_id,
              b.batch_code,
              b.title,
              b.instructor_name,
              b.schedule_description,
              b.max_capacity,
              b.status::text AS status,
              COUNT(be.id) FILTER (WHERE be.status = 'active')::int AS enrolled_count
       FROM public.live_batches b
       LEFT JOIN public.batch_enrollments be ON be.batch_id = b.id
       WHERE b.status IN ('upcoming', 'ongoing')
         AND b.is_published = TRUE
       GROUP BY b.id
       ORDER BY b.start_date ASC, b.created_at DESC`
    ),
  ]);

  const approvedCourses = filterAndOrderApprovedCourses(
    coursesRes.rows.map((r) => ({
      id: r.id,
      slug: r.slug,
      title: r.title,
      deliveryType: r.delivery_type,
      supportsELearning:
        typeof r.supports_e_learning === 'boolean'
          ? r.supports_e_learning
          : r.delivery_type === 'RECORDED_SELF_PACED',
      supportsLiveTraining:
        typeof r.supports_live_training === 'boolean'
          ? r.supports_live_training
          : r.delivery_type === 'LIVE_INSTRUCTOR_LED',
      displayOrder: r.display_order,
    }))
  );

  const batches: GrantEnrollmentBatchOption[] = batchesRes.rows
    .map((b) => {
      const maxCapacity = Number(b.max_capacity || 0);
      const enrolledCount = Number(b.enrolled_count || 0);
      const availableSeats =
        maxCapacity > 0 ? Math.max(0, maxCapacity - enrolledCount) : null;
      return {
        id: b.id,
        courseId: b.course_id,
        batchCode: b.batch_code,
        title: b.title,
        instructorName: b.instructor_name || 'YSM Faculty',
        scheduleDescription: b.schedule_description || 'Schedule TBA',
        maxCapacity,
        enrolledCount,
        availableSeats,
        status: b.status,
      };
    })
    .filter((b) => b.availableSeats === null || b.availableSeats > 0);

  return {
    courses: approvedCourses.map((c) => ({
      id: c.id,
      slug: c.slug,
      title: c.title,
      deliveryType: c.deliveryType,
      supportsELearning: c.supportsELearning,
      supportsLiveTraining: c.supportsLiveTraining,
    })),
    batches,
  };
}
