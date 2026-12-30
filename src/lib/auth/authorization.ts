import { requireAuth, requireRole } from '@/lib/auth/session';
import { getCourseById, getEnrollment, hasCourseAccess } from '@/lib/db';
import { User, Course, Enrollment } from '@/lib/db/schema';

/**
 * Ensures the requester is authenticated and active.
 */
export async function requireAuthUser(): Promise<User> {
  return await requireAuth();
}

/**
 * Ensures the requester has the 'admin' role.
 * Throws 'FORBIDDEN' otherwise.
 */
export async function requireAdmin(): Promise<User> {
  return await requireRole(['admin']);
}

/**
 * Ensures the requester has either 'admin' or 'instructor' role.
 * Throws 'FORBIDDEN' otherwise.
 */
export async function requireInstructorOrAdmin(): Promise<User> {
  return await requireRole(['admin', 'instructor']);
}

/**
 * Strict Course Ownership Authorization Guard:
 * - Admin role: Has universal course management and curriculum access.
 * - Instructor role: Strictly authorized ONLY for courses where course.instructorId === user.id
 *   or course.instructorIds includes user.id.
 * - Throws 'FORBIDDEN' if instructor attempts to modify another instructor's course.
 * - Returns { user, course } for authoritative mutation context.
 */
export async function requireCourseOwnership(
  courseId: string
): Promise<{ user: User; course: Course }> {
  const user = await requireInstructorOrAdmin();
  const course = await getCourseById(courseId);

  if (!course) {
    throw new Error('Course not found.');
  }

  if (user.role === 'admin') {
    return { user, course };
  }

  // Instructor role: verify authoritative ownership
  const isAssigned =
    course.instructorId === user.id ||
    (Array.isArray(course.instructorIds) && course.instructorIds.includes(user.id));

  if (!isAssigned) {
    throw new Error('FORBIDDEN: You do not have permission to manage this course.');
  }

  return { user, course };
}

/**
 * Verifies that the authenticated user is authorized to access a course:
 * - Admin: universal preview access.
 * - Instructor: strictly assigned/owned courses via requireCourseOwnership()
 *   (or an active personal enrollment).
 * - Student: active, unexpired course enrollment required.
 */
export async function requireActiveEnrollment(
  courseId: string
): Promise<{ user: User; enrollment?: Enrollment }> {
  const user = await requireAuth();

  if (user.role === 'admin') {
    return { user };
  }

  if (user.role === 'instructor') {
    try {
      await requireCourseOwnership(courseId);
      return { user };
    } catch {
      // Allow fallback only if the instructor personally holds an active enrollment
      const enrollment = await getEnrollment(user.id, courseId);
      const isAuthorized = await hasCourseAccess(user.id, courseId);
      if (isAuthorized && enrollment && enrollment.status === 'active') {
        return { user, enrollment };
      }
      throw new Error('FORBIDDEN: Instructors may only access assigned or actively enrolled courses.');
    }
  }

  const enrollment = await getEnrollment(user.id, courseId);
  const isAuthorized = await hasCourseAccess(user.id, courseId);

  if (!isAuthorized || !enrollment || enrollment.status !== 'active') {
    throw new Error('FORBIDDEN: An active, unexpired course enrollment is required.');
  }

  return { user, enrollment };
}
