'use server';

import crypto from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/auth/authorization';
import { getPool } from '@/lib/db/postgres';
import { createEnrollment, logAuditAction, revokeEnrollment } from '@/lib/db';
import { adminResetStudentMfa, revokeAllUserSessions } from '@/lib/auth/session-mfa-store';
import { sendTransactionalEmail } from '@/lib/email/mailer';
import { buildCourseNotificationTemplate } from '@/lib/email/templates';

export async function updateStudentEnrollmentAction(params: {
  enrollmentId: string;
  studentId: string;
  status?: 'active' | 'suspended' | 'revoked' | 'expired';
  enrolledAt?: string;
  expiresAt?: string | null;
  transferToCourseId?: string;
}) {
  const admin = await requireAdmin();
  const pool = getPool();
  if (!pool) return { success: false, error: 'Database pool is not configured.' };

  if (params.transferToCourseId) {
    const dup = await pool.query(
      'SELECT id FROM public.enrollments WHERE student_id = $1 AND course_id = $2 AND id <> $3 LIMIT 1',
      [params.studentId, params.transferToCourseId, params.enrollmentId]
    );
    if (dup.rows.length > 0) {
      return {
        success: false,
        error: 'Student already has an enrollment record for the target course.',
      };
    }
  }

  const enrolledIso = params.enrolledAt ? new Date(params.enrolledAt).toISOString() : null;
  const expiresIso =
    params.expiresAt === null
      ? null
      : params.expiresAt
      ? new Date(params.expiresAt).toISOString()
      : undefined;

  if (enrolledIso && expiresIso && new Date(enrolledIso) > new Date(expiresIso)) {
    return { success: false, error: 'Expiry date must be on or after the start date.' };
  }

  // PostgreSQL `enrollment_status` enum supports active | suspended | completed | expired.
  // Revocation maps to 'suspended' (matching revokeEnrollment in db/index.ts).
  const dbStatus = params.status === 'revoked' ? 'suspended' : params.status ?? null;

  await pool.query(
    `UPDATE public.enrollments
     SET status = COALESCE($3::enrollment_status, status),
         enrolled_at = COALESCE($4::timestamptz, enrolled_at),
         expires_at = CASE WHEN $5::boolean THEN $6::timestamptz ELSE expires_at END,
         course_id = COALESCE($7, course_id)
     WHERE id = $1 AND student_id = $2`,
    [
      params.enrollmentId,
      params.studentId,
      dbStatus,
      enrolledIso,
      expiresIso !== undefined,
      expiresIso ?? null,
      params.transferToCourseId ?? null,
    ]
  );

  logAuditAction(
    admin.id,
    params.status === 'revoked' ? 'ENROLLMENT_REVOKED' : 'ENROLLMENT_UPDATED',
    'Enrollment',
    params.enrollmentId,
    {
      studentId: params.studentId,
      status: params.status,
      dbStatus,
      transferToCourseId: params.transferToCourseId,
    }
  );

  revalidatePath('/admin/students');
  revalidatePath(`/admin/students/${params.studentId}`);
  revalidatePath('/learning');
  return { success: true };
}

export async function updateStudentAccountStatusAction(studentId: string, isActive: boolean) {
  const admin = await requireAdmin();
  const pool = getPool();
  if (!pool) return { success: false, error: 'Database pool is not configured.' };

  const client = await pool.connect();
  let updated = false;
  try {
    await client.query('BEGIN');
    const res = await client.query(
      `UPDATE public.users
       SET is_active = $2,
           session_version = CASE WHEN $2 = false THEN session_version + 1 ELSE session_version END,
           updated_at = NOW()
       WHERE id = $1 AND role = 'student'
       RETURNING id`,
      [studentId, isActive]
    );
    updated = res.rows.length > 0;
    if (updated && !isActive) {
      await client.query(
        `DO $$
         BEGIN
           IF to_regclass('public.user_sessions') IS NOT NULL THEN
             UPDATE public.user_sessions
             SET revoked_at = NOW(), revoke_reason = 'ACCOUNT_DEACTIVATED'
             WHERE user_id = $1 AND revoked_at IS NULL;
           END IF;
         END $$;`,
        [studentId]
      );
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  if (!updated) {
    return { success: false, error: 'Student account not found.' };
  }

  logAuditAction(
    admin.id,
    isActive ? 'STUDENT_ACCOUNT_ACTIVATED' : 'STUDENT_ACCOUNT_SUSPENDED',
    'User',
    studentId,
    { studentId, isActive }
  );

  revalidatePath('/admin/students');
  revalidatePath(`/admin/students/${studentId}`);
  return { success: true };
}

export async function bulkEnrollStudentsAction(studentIds: string[], courseId: string) {
  const admin = await requireAdmin();
  if (!Array.isArray(studentIds) || studentIds.length === 0 || !courseId) {
    return { success: false, succeeded: 0, failed: [{ studentId: '-', reason: 'Select students and a course.' }] };
  }

  let succeeded = 0;
  const failed: Array<{ studentId: string; reason: string }> = [];

  for (const sid of studentIds.slice(0, 100)) {
    try {
      await createEnrollment(sid, courseId, 'manual_admin');
      succeeded++;
    } catch (err) {
      failed.push({
        studentId: sid,
        reason: err instanceof Error ? err.message : 'Enrollment failed',
      });
    }
  }

  logAuditAction(admin.id, 'BULK_ENROLLMENT_EXECUTED', 'Course', courseId, {
    requested: studentIds.length,
    succeeded,
    failedCount: failed.length,
  });

  revalidatePath('/admin/students');
  revalidatePath('/admin/enrollments');
  return { success: failed.length === 0, succeeded, failed };
}

export async function bulkRevokeStudentsAction(studentIds: string[], courseId: string) {
  const admin = await requireAdmin();
  if (!Array.isArray(studentIds) || studentIds.length === 0 || !courseId) {
    return { success: false, succeeded: 0, failed: [{ studentId: '-', reason: 'Select students and a course.' }] };
  }

  let succeeded = 0;
  const failed: Array<{ studentId: string; reason: string }> = [];

  for (const sid of studentIds.slice(0, 100)) {
    try {
      const ok = await revokeEnrollment(sid, courseId, admin.id);
      if (ok) succeeded++;
      else failed.push({ studentId: sid, reason: 'No active enrollment found for this course' });
    } catch (err) {
      failed.push({
        studentId: sid,
        reason: err instanceof Error ? err.message : 'Revocation failed',
      });
    }
  }

  logAuditAction(admin.id, 'BULK_REVOCATION_EXECUTED', 'Course', courseId, {
    requested: studentIds.length,
    succeeded,
    failedCount: failed.length,
  });

  revalidatePath('/admin/students');
  revalidatePath('/admin/enrollments');
  return { success: failed.length === 0, succeeded, failed };
}

export async function bulkUpdateStudentAccountStatusAction(
  studentIds: string[],
  isActive: boolean
) {
  const admin = await requireAdmin();
  const pool = getPool();
  if (!pool) return { success: false, succeeded: 0, failed: [{ studentId: '-', reason: 'Database unavailable' }] };
  if (!Array.isArray(studentIds) || studentIds.length === 0) {
    return { success: false, succeeded: 0, failed: [{ studentId: '-', reason: 'No students selected.' }] };
  }

  let succeeded = 0;
  const failed: Array<{ studentId: string; reason: string }> = [];

  for (const sid of studentIds.slice(0, 100)) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const res = await client.query(
        `UPDATE public.users
         SET is_active = $2,
             session_version = CASE WHEN $2 = false THEN session_version + 1 ELSE session_version END,
             updated_at = NOW()
         WHERE id = $1 AND role = 'student'
         RETURNING id`,
        [sid, isActive]
      );
      if (res.rows.length > 0) {
        if (!isActive) {
          await client.query(
            `DO $$
             BEGIN
               IF to_regclass('public.user_sessions') IS NOT NULL THEN
                 UPDATE public.user_sessions
                 SET revoked_at = NOW(), revoke_reason = 'ACCOUNT_DEACTIVATED'
                 WHERE user_id = $1 AND revoked_at IS NULL;
               END IF;
             END $$;`,
            [sid]
          );
        }
        await client.query('COMMIT');
        succeeded++;
      } else {
        await client.query('ROLLBACK');
        failed.push({ studentId: sid, reason: 'Student not found' });
      }
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      failed.push({
        studentId: sid,
        reason: err instanceof Error ? err.message : 'Update failed',
      });
    } finally {
      client.release();
    }
  }

  logAuditAction(admin.id, 'BULK_STUDENT_STATUS_UPDATED', 'User', 'bulk', {
    isActive,
    succeeded,
    failedCount: failed.length,
  });

  revalidatePath('/admin/students');
  return { success: failed.length === 0, succeeded, failed };
}

export async function bulkEmailStudentsAction(params: {
  studentIds: string[];
  subject: string;
  message: string;
}) {
  const admin = await requireAdmin();
  const pool = getPool();
  if (!pool) return { success: false, succeeded: 0, failed: [{ studentId: '-', reason: 'Database unavailable' }] };

  const subject = (params.subject || '').trim();
  const message = (params.message || '').trim();
  if (subject.length < 3 || message.length < 5) {
    return {
      success: false,
      succeeded: 0,
      failed: [{ studentId: '-', reason: 'Subject and message are required.' }],
    };
  }

  const usersRes = await pool.query<{ id: string; name: string; email: string }>(
    `SELECT id, name, email FROM public.users WHERE id = ANY($1::varchar[]) AND role = 'student'`,
    [params.studentIds.slice(0, 100)]
  );

  let succeeded = 0;
  const failed: Array<{ studentId: string; reason: string }> = [];

  for (const u of usersRes.rows) {
    const tpl = buildCourseNotificationTemplate({
      recipientName: u.name,
      courseTitle: 'YSM Infotech Student Update',
      headline: subject,
      message,
    });
    const res = await sendTransactionalEmail({
      category: 'course_notification',
      toEmail: u.email,
      ...tpl,
    });
    if (res.sent) {
      succeeded++;
    } else {
      failed.push({ studentId: u.email, reason: res.errorCode || 'SMTP delivery failed' });
    }
  }

  logAuditAction(admin.id, 'BULK_STUDENT_EMAIL_SENT', 'User', 'bulk', {
    subject,
    succeeded,
    failedCount: failed.length,
  });

  return { success: failed.length === 0, succeeded, failed };
}

const MIN_STUDENT_NOTE_LENGTH = 2;
const MAX_STUDENT_NOTE_LENGTH = 5000;

export async function addStudentNoteAction(studentId: string, noteContent: string) {
  const admin = await requireAdmin();
  const pool = getPool();
  if (!pool) return { success: false, error: 'Database pool is not configured.' };

  const content = (noteContent || '').trim();
  if (content.length < MIN_STUDENT_NOTE_LENGTH) {
    return {
      success: false,
      error: `Note content must be at least ${MIN_STUDENT_NOTE_LENGTH} characters.`,
    };
  }
  if (content.length > MAX_STUDENT_NOTE_LENGTH) {
    return {
      success: false,
      error: `Note content must not exceed ${MAX_STUDENT_NOTE_LENGTH} characters.`,
    };
  }

  const id = `note_${crypto.randomBytes(8).toString('hex')}`;
  try {
    await pool.query(
      `INSERT INTO public.student_notes (id, student_id, note_content, created_by)
       VALUES ($1, $2, $3, $4)`,
      [id, studentId, content, admin.id]
    );
  } catch (err: unknown) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
    if (code === '42P01') {
      return {
        success: false,
        error: 'Pending migration: apply 20261224000001_student_notes.sql first.',
      };
    }
    throw err;
  }

  logAuditAction(admin.id, 'STUDENT_NOTE_ADDED', 'User', studentId, {
    studentId,
    noteId: id,
  });
  revalidatePath(`/admin/students/${studentId}`);
  return { success: true };
}

export async function deleteStudentNoteAction(studentId: string, noteId: string) {
  const admin = await requireAdmin();
  const pool = getPool();
  if (!pool) return { success: false, error: 'Database pool is not configured.' };

  let deletedCount = 0;
  try {
    const res = await pool.query(
      'DELETE FROM public.student_notes WHERE id = $1 AND student_id = $2',
      [noteId, studentId]
    );
    deletedCount = res.rowCount ?? 0;
  } catch (err: unknown) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
    if (code === '42P01') {
      return { success: false, error: 'Pending migration: student_notes table not applied.' };
    }
    throw err;
  }

  if (deletedCount === 0) {
    return { success: false, error: 'Note not found or already deleted.' };
  }

  logAuditAction(admin.id, 'STUDENT_NOTE_DELETED', 'User', studentId, {
    studentId,
    noteId,
  });
  revalidatePath(`/admin/students/${studentId}`);
  return { success: true };
}

export async function revokeStudentActiveSessionAction(studentId: string) {
  const admin = await requireAdmin();
  const revokedCount = await revokeAllUserSessions(studentId, 'ADMIN_REVOKED');
  await logAuditAction(admin.id, 'ADMIN_REVOKED_STUDENT_SESSION', 'User', studentId, {
    studentId,
    revokedCount,
  });
  revalidatePath(`/admin/students/${studentId}`);
  return { success: true, revokedCount };
}

export async function resetStudentMfaAction(studentId: string) {
  const admin = await requireAdmin();
  await adminResetStudentMfa(studentId);
  await logAuditAction(admin.id, 'ADMIN_RESET_STUDENT_MFA', 'User', studentId, {
    studentId,
  });
  revalidatePath(`/admin/students/${studentId}`);
  return { success: true };
}
