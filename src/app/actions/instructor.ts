'use server';

import crypto from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { requireCourseOwnership, requireInstructorOrAdmin } from '@/lib/auth/authorization';
import { getPool } from '@/lib/db/postgres';
import { logAuditAction } from '@/lib/db';

function sanitizePlainText(input: string, maxLen: number): string {
  return String(input || '')
    .replace(/[<>]/g, '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .trim()
    .slice(0, maxLen);
}

/**
 * Self-only instructor profile update.
 * Strict allowlist: name, title, bio, expertise.
 * Never accepts userId, role, permissions, or assignedCourseIds (anti mass-assignment).
 */
export async function updateOwnInstructorProfileAction(input: {
  name: string;
  title: string;
  bio: string;
  expertise: string[];
}): Promise<{ success: boolean; message: string }> {
  const user = await requireInstructorOrAdmin();

  const name = sanitizePlainText(input.name, 120);
  const title = sanitizePlainText(input.title, 160);
  const bio = sanitizePlainText(input.bio, 2000);
  const expertise = Array.isArray(input.expertise)
    ? input.expertise
        .map((e) => sanitizePlainText(e, 60))
        .filter((e) => e.length >= 2)
        .slice(0, 15)
    : [];

  if (name.length < 2) {
    return { success: false, message: 'Display name must be at least 2 characters.' };
  }

  const pool = getPool();
  if (!pool) return { success: false, message: 'Database unavailable.' };

  try {
    await pool.query(`UPDATE public.users SET name = $2 WHERE id = $1`, [user.id, name]);
    await pool.query(
      `INSERT INTO public.instructor_profiles (user_id, title, bio, expertise)
       VALUES ($1, $2, $3, $4::text[])
       ON CONFLICT (user_id) DO UPDATE
         SET title = EXCLUDED.title,
             bio = EXCLUDED.bio,
             expertise = EXCLUDED.expertise`,
      [user.id, title || null, bio || null, expertise]
    );

    try {
      logAuditAction(user.id, 'INSTRUCTOR_PROFILE_UPDATED', 'User', user.id, {
        titleLength: title.length,
        bioLength: bio.length,
        expertiseCount: expertise.length,
      });
    } catch {
      // Secondary audit warning must not fail a committed profile update
    }

    revalidatePath('/instructor');
    revalidatePath('/instructor/profile');
    return { success: true, message: 'Instructor profile updated successfully.' };
  } catch (err) {
    console.error('[INSTRUCTOR_PROFILE] Update failed:', err instanceof Error ? err.message : 'Unknown');
    return { success: false, message: 'Unable to update profile right now.' };
  }
}

/**
 * Create a course-scoped announcement.
 * Strictly validates course ownership via requireCourseOwnership(courseId).
 * Plain-text sanitized to prevent stored XSS.
 */
export async function createInstructorAnnouncementAction(input: {
  courseId: string;
  title: string;
  message: string;
  publishNow: boolean;
}): Promise<{ success: boolean; message: string }> {
  const courseId = String(input.courseId || '').trim();
  if (!courseId) return { success: false, message: 'Please select an assigned course.' };

  let user;
  try {
    const ownership = await requireCourseOwnership(courseId);
    user = ownership.user;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'FORBIDDEN';
    return {
      success: false,
      message: msg.startsWith('FORBIDDEN')
        ? 'You do not have permission to post announcements for this course.'
        : 'Unable to verify course ownership.',
    };
  }

  const title = sanitizePlainText(input.title, 200);
  const message = sanitizePlainText(input.message, 4000);
  if (title.length < 3) {
    return { success: false, message: 'Announcement title must be at least 3 characters.' };
  }
  if (message.length < 5) {
    return { success: false, message: 'Announcement message must be at least 5 characters.' };
  }

  const pool = getPool();
  if (!pool) return { success: false, message: 'Database unavailable.' };

  const id = `ann_${crypto.randomBytes(8).toString('hex')}`;
  const status = input.publishNow ? 'published' : 'draft';

  try {
    await pool.query(
      `INSERT INTO public.announcements
         (id, title, message, target_audience, course_id, status, published_at, created_by, created_at, updated_at)
       VALUES ($1, $2, $3, 'specific_course', $4, $5, $6, $7, NOW(), NOW())`,
      [id, title, message, courseId, status, input.publishNow ? new Date() : null, user.id]
    );

    try {
      logAuditAction(user.id, 'INSTRUCTOR_ANNOUNCEMENT_CREATED', 'Announcement', id, {
        courseId,
        status,
      });
    } catch {
      // Secondary audit log warning only
    }

    revalidatePath('/instructor/announcements');
    return {
      success: true,
      message: input.publishNow ? 'Announcement published.' : 'Announcement saved as draft.',
    };
  } catch (err) {
    console.error('[INSTRUCTOR_ANN] Create failed:', err instanceof Error ? err.message : 'Unknown');
    return { success: false, message: 'Unable to save announcement right now.' };
  }
}

/**
 * Archive an announcement owned by the authenticated instructor (or admin).
 */
export async function archiveInstructorAnnouncementAction(
  announcementId: string
): Promise<{ success: boolean; message: string }> {
  const user = await requireInstructorOrAdmin();
  const cleanId = String(announcementId || '').trim();
  if (!cleanId) return { success: false, message: 'Invalid announcement ID.' };

  const pool = getPool();
  if (!pool) return { success: false, message: 'Database unavailable.' };

  try {
    const res =
      user.role === 'admin'
        ? await pool.query(
            `UPDATE public.announcements SET status = 'archived', updated_at = NOW() WHERE id = $1 RETURNING id`,
            [cleanId]
          )
        : await pool.query(
            `UPDATE public.announcements SET status = 'archived', updated_at = NOW() WHERE id = $1 AND created_by = $2 RETURNING id`,
            [cleanId, user.id]
          );

    if (res.rows.length === 0) {
      return { success: false, message: 'Announcement not found or not permitted.' };
    }

    revalidatePath('/instructor/announcements');
    return { success: true, message: 'Announcement archived.' };
  } catch (err) {
    console.error('[INSTRUCTOR_ANN] Archive failed:', err instanceof Error ? err.message : 'Unknown');
    return { success: false, message: 'Unable to archive announcement.' };
  }
}
