'use server';

import crypto from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/auth/authorization';
import { hashPassword } from '@/lib/auth/crypto';
import { withTransaction, requirePool } from '@/lib/db/postgres';
import { logAuditAction } from '@/lib/db';

export interface AdminInstructorInput {
  name: string;
  email: string;
  title: string;
  bio: string;
  expertise: string[];
  assignedCourseIds: string[];
  isActive: boolean;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function normalizeText(value: unknown, maxLen: number): string {
  return String(value ?? '').trim().slice(0, maxLen);
}

function normalizeExpertise(items: unknown): string[] {
  if (!Array.isArray(items)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const cleaned = String(raw ?? '').trim().slice(0, 60);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= 20) break;
  }
  return out;
}

function normalizeCourseIds(items: unknown): string[] {
  if (!Array.isArray(items)) return [];
  return Array.from(
    new Set(items.map((id) => String(id ?? '').trim()).filter(Boolean))
  );
}

function validateInstructorInput(input: AdminInstructorInput) {
  const name = normalizeText(input.name, 120);
  const email = normalizeText(input.email, 255).toLowerCase();
  const title = normalizeText(input.title, 160);
  const bio = normalizeText(input.bio, 1200);
  const expertise = normalizeExpertise(input.expertise);
  const assignedCourseIds = normalizeCourseIds(input.assignedCourseIds);
  const isActive = Boolean(input.isActive);

  if (name.length < 2) {
    return { error: 'Full name must be at least 2 characters.' } as const;
  }
  if (!EMAIL_RE.test(email)) {
    return { error: 'Please enter a valid email address.' } as const;
  }
  if (title.length < 2) {
    return { error: 'Professional designation is required.' } as const;
  }
  if (bio.length > 0 && bio.length < 10) {
    return { error: 'Biography must be at least 10 characters when provided.' } as const;
  }

  return {
    data: { name, email, title, bio, expertise, assignedCourseIds, isActive },
  } as const;
}

export async function createAdminInstructorAction(input: AdminInstructorInput): Promise<{
  success: boolean;
  instructorId?: string;
  error?: string;
}> {
  const admin = await requireAdmin();
  const validated = validateInstructorInput(input);
  if ('error' in validated) return { success: false, error: validated.error };
  const v = validated.data;

  try {
    const newUserId = `usr_inst_${crypto.randomBytes(6).toString('hex')}`;
    const profileId = `ip_${crypto.randomBytes(6).toString('hex')}`;
    // High-entropy random password hash: faculty sets their own password via reset/activation.
    const randomPassword = crypto.randomBytes(32).toString('base64url');
    const { hash, salt } = hashPassword(randomPassword);

    await withTransaction(async (client) => {
      const dupRes = await client.query<{ id: string }>(
        `SELECT id FROM public.users WHERE LOWER(email) = LOWER($1) LIMIT 1;`,
        [v.email]
      );
      if (dupRes.rows.length > 0) {
        throw new Error('DUPLICATE_EMAIL');
      }

      if (v.assignedCourseIds.length > 0) {
        const courseRes = await client.query<{ id: string }>(
          `SELECT id FROM public.courses WHERE id = ANY($1::text[]);`,
          [v.assignedCourseIds]
        );
        if (courseRes.rows.length !== v.assignedCourseIds.length) {
          throw new Error('INVALID_COURSE');
        }
      }

      await client.query(
        `INSERT INTO public.users (id, email, password_hash, salt, name, role, is_active, session_version)
         VALUES ($1, $2, $3, $4, $5, 'instructor', $6, 1);`,
        [newUserId, v.email, hash, salt, v.name, v.isActive]
      );

      await client.query(
        `INSERT INTO public.instructor_profiles (id, user_id, title, bio, expertise)
         VALUES ($1, $2, $3, $4, $5::text[]);`,
        [profileId, newUserId, v.title, v.bio || null, v.expertise]
      );

      if (v.assignedCourseIds.length > 0) {
        await client.query(
          `UPDATE public.courses
           SET instructor_id = $1,
               instructor_name = $2,
               instructor_title = $3,
               updated_at = NOW()
           WHERE id = ANY($4::text[]);`,
          [newUserId, v.name, v.title, v.assignedCourseIds]
        );
      }
    });

    logAuditAction(admin.id, 'INSTRUCTOR_CREATED', 'InstructorProfile', newUserId, {
      email: v.email,
      assignedCoursesCount: v.assignedCourseIds.length,
      isActive: v.isActive,
    });

    revalidatePath('/admin/instructors');
    revalidatePath('/admin/courses');
    revalidatePath('/instructor');
    return { success: true, instructorId: newUserId };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '';
    const pgCode =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    if (msg === 'DUPLICATE_EMAIL' || pgCode === '23505') {
      return { success: false, error: 'An account with this email address already exists.' };
    }
    if (msg === 'INVALID_COURSE') {
      return { success: false, error: 'One or more selected courses do not exist.' };
    }
    return { success: false, error: 'Failed to create instructor account. Please try again.' };
  }
}

export async function updateAdminInstructorAction(
  instructorId: string,
  input: AdminInstructorInput
): Promise<{ success: boolean; error?: string }> {
  const admin = await requireAdmin();
  const targetId = String(instructorId ?? '').trim();
  if (!targetId) return { success: false, error: 'Invalid instructor identifier.' };

  const validated = validateInstructorInput(input);
  if ('error' in validated) return { success: false, error: validated.error };
  const v = validated.data;

  // Prevent an admin from deactivating their own currently active session.
  if (targetId === admin.id && !v.isActive) {
    return { success: false, error: 'You cannot deactivate your own active admin account.' };
  }

  try {
    await withTransaction(async (client) => {
      const targetRes = await client.query<{ id: string; role: string; is_active: boolean }>(
        `SELECT id, role, is_active FROM public.users WHERE id = $1 FOR UPDATE;`,
        [targetId]
      );
      const target = targetRes.rows[0];
      if (!target || (target.role !== 'instructor' && target.role !== 'admin')) {
        throw new Error('NOT_FOUND');
      }

      const dupRes = await client.query<{ id: string }>(
        `SELECT id FROM public.users WHERE LOWER(email) = LOWER($1) AND id <> $2 LIMIT 1;`,
        [v.email, targetId]
      );
      if (dupRes.rows.length > 0) {
        throw new Error('DUPLICATE_EMAIL');
      }

      if (v.assignedCourseIds.length > 0) {
        const courseRes = await client.query<{ id: string }>(
          `SELECT id FROM public.courses WHERE id = ANY($1::text[]);`,
          [v.assignedCourseIds]
        );
        if (courseRes.rows.length !== v.assignedCourseIds.length) {
          throw new Error('INVALID_COURSE');
        }
      }

      const revoking = target.is_active && !v.isActive;
      await client.query(
        `UPDATE public.users
         SET name = $2,
             email = $3,
             is_active = $4,
             session_version = CASE WHEN $5 THEN COALESCE(session_version, 1) + 1 ELSE session_version END,
             updated_at = NOW()
         WHERE id = $1;`,
        [targetId, v.name, v.email, v.isActive, revoking]
      );

      await client.query(
        `INSERT INTO public.instructor_profiles (id, user_id, title, bio, expertise)
         VALUES ($1, $2, $3, $4, $5::text[])
         ON CONFLICT (user_id) DO UPDATE
           SET title = EXCLUDED.title,
               bio = EXCLUDED.bio,
               expertise = EXCLUDED.expertise,
               updated_at = NOW();`,
        [`ip_${crypto.randomBytes(6).toString('hex')}`, targetId, v.title, v.bio || null, v.expertise]
      );

      // Reassign courses removed from this faculty member to the acting admin (FK NOT NULL safe).
      await client.query(
        `UPDATE public.courses
         SET instructor_id = $2,
             instructor_name = $3,
             instructor_title = 'Academic Administration',
             updated_at = NOW()
         WHERE instructor_id = $1
           AND NOT (id = ANY($4::text[]));`,
        [targetId, admin.id, admin.name, v.assignedCourseIds]
      );

      // Assign selected courses & sync denormalized faculty name/title.
      if (v.assignedCourseIds.length > 0) {
        await client.query(
          `UPDATE public.courses
           SET instructor_id = $1,
               instructor_name = $2,
               instructor_title = $3,
               updated_at = NOW()
           WHERE id = ANY($4::text[]);`,
          [targetId, v.name, v.title, v.assignedCourseIds]
        );
      }
    });

    logAuditAction(admin.id, 'INSTRUCTOR_UPDATED', 'InstructorProfile', targetId, {
      email: v.email,
      assignedCoursesCount: v.assignedCourseIds.length,
      isActive: v.isActive,
    });

    revalidatePath('/admin/instructors');
    revalidatePath('/admin/courses');
    revalidatePath('/instructor');
    return { success: true };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '';
    const pgCode =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    if (msg === 'NOT_FOUND') {
      return { success: false, error: 'Faculty member not found.' };
    }
    if (msg === 'DUPLICATE_EMAIL' || pgCode === '23505') {
      return { success: false, error: 'Another account already uses this email address.' };
    }
    if (msg === 'INVALID_COURSE') {
      return { success: false, error: 'One or more selected courses do not exist.' };
    }
    return { success: false, error: 'Failed to update faculty profile. Please try again.' };
  }
}

export async function updateInstructorAssignmentsAction(
  instructorId: string,
  courseIds: string[]
): Promise<{ success: boolean; error?: string }> {
  const admin = await requireAdmin();
  const targetId = String(instructorId ?? '').trim();
  if (!targetId) return { success: false, error: 'Invalid instructor identifier.' };
  const normalizedIds = normalizeCourseIds(courseIds);

  try {
    await withTransaction(async (client) => {
      const targetRes = await client.query<{ id: string; name: string; role: string; title: string | null }>(
        `SELECT u.id, u.name, u.role, p.title
         FROM public.users u
         LEFT JOIN public.instructor_profiles p ON p.user_id = u.id
         WHERE u.id = $1 FOR UPDATE OF u;`,
        [targetId]
      );
      const target = targetRes.rows[0];
      if (!target || (target.role !== 'instructor' && target.role !== 'admin')) {
        throw new Error('NOT_FOUND');
      }

      if (normalizedIds.length > 0) {
        const courseRes = await client.query<{ id: string }>(
          `SELECT id FROM public.courses WHERE id = ANY($1::text[]);`,
          [normalizedIds]
        );
        if (courseRes.rows.length !== normalizedIds.length) {
          throw new Error('INVALID_COURSE');
        }
      }

      await client.query(
        `UPDATE public.courses
         SET instructor_id = $2,
             instructor_name = $3,
             instructor_title = 'Academic Administration',
             updated_at = NOW()
         WHERE instructor_id = $1
           AND NOT (id = ANY($4::text[]));`,
        [targetId, admin.id, admin.name, normalizedIds]
      );

      if (normalizedIds.length > 0) {
        await client.query(
          `UPDATE public.courses
           SET instructor_id = $1,
               instructor_name = $2,
               instructor_title = $3,
               updated_at = NOW()
           WHERE id = ANY($4::text[]);`,
          [targetId, target.name, target.title || 'Senior Corporate Faculty', normalizedIds]
        );
      }
    });

    logAuditAction(admin.id, 'INSTRUCTOR_ASSIGNMENTS_UPDATED', 'InstructorProfile', targetId, {
      assignedCoursesCount: normalizedIds.length,
    });

    revalidatePath('/admin/instructors');
    revalidatePath('/admin/courses');
    revalidatePath('/instructor');
    return { success: true };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '';
    if (msg === 'NOT_FOUND') return { success: false, error: 'Faculty member not found.' };
    if (msg === 'INVALID_COURSE') return { success: false, error: 'One or more selected courses do not exist.' };
    return { success: false, error: 'Failed to update course assignments.' };
  }
}

export async function setInstructorActiveStatusAction(
  instructorId: string,
  isActive: boolean
): Promise<{ success: boolean; error?: string }> {
  const admin = await requireAdmin();
  const targetId = String(instructorId ?? '').trim();
  if (!targetId) return { success: false, error: 'Invalid instructor identifier.' };

  if (targetId === admin.id && !isActive) {
    return { success: false, error: 'You cannot deactivate your own active admin account.' };
  }

  try {
    await withTransaction(async (client) => {
      const targetRes = await client.query<{ id: string; role: string }>(
        `SELECT id, role FROM public.users WHERE id = $1 FOR UPDATE;`,
        [targetId]
      );
      const target = targetRes.rows[0];
      if (!target || (target.role !== 'instructor' && target.role !== 'admin')) {
        throw new Error('NOT_FOUND');
      }

      await client.query(
        `UPDATE public.users
         SET is_active = $2,
             session_version = CASE WHEN $2 = FALSE THEN COALESCE(session_version, 1) + 1 ELSE session_version END,
             updated_at = NOW()
         WHERE id = $1;`,
        [targetId, Boolean(isActive)]
      );
    });

    logAuditAction(
      admin.id,
      isActive ? 'INSTRUCTOR_ACTIVATED' : 'INSTRUCTOR_DEACTIVATED',
      'InstructorProfile',
      targetId,
      { isActive: Boolean(isActive) }
    );

    revalidatePath('/admin/instructors');
    revalidatePath('/instructor');
    return { success: true };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '';
    if (msg === 'NOT_FOUND') return { success: false, error: 'Faculty member not found.' };
    return { success: false, error: 'Failed to update faculty status.' };
  }
}

interface QueryableClient {
  query: <T = Record<string, unknown>>(
    text: string,
    values?: unknown[]
  ) => Promise<{ rows: T[] }>;
}

const INSTRUCTOR_DEPENDENCY_CHECKS: Array<{ label: string; sql: string; tableReg?: string }> = [
  {
    label: 'assigned course(s)',
    sql: 'SELECT COUNT(*)::int AS cnt FROM public.courses WHERE instructor_id = $1;',
  },
  {
    label: 'live batch(es)',
    sql: 'SELECT COUNT(*)::int AS cnt FROM public.live_batches WHERE instructor_id = $1;',
  },
  {
    label: 'batch enrollment record(s)',
    tableReg: 'public.batch_enrollments',
    sql: 'SELECT COUNT(*)::int AS cnt FROM public.batch_enrollments WHERE student_id = $1;',
  },
  {
    label: 'attendance record(s)',
    sql: 'SELECT COUNT(*)::int AS cnt FROM public.attendance_records WHERE marked_by_instructor_id = $1 OR student_id = $1;',
  },
  {
    label: 'enrollment record(s)',
    sql: 'SELECT COUNT(*)::int AS cnt FROM public.enrollments WHERE student_id = $1;',
  },
  {
    label: 'course progress record(s)',
    sql: 'SELECT COUNT(*)::int AS cnt FROM public.course_progress WHERE student_id = $1;',
  },
  {
    label: 'lesson progress record(s)',
    sql: 'SELECT COUNT(*)::int AS cnt FROM public.lesson_progress WHERE student_id = $1;',
  },
  {
    label: 'order / payment record(s)',
    sql: 'SELECT COUNT(*)::int AS cnt FROM public.orders WHERE user_id = $1;',
  },
  {
    label: 'payment attempt record(s)',
    tableReg: 'public.payment_attempts',
    sql: 'SELECT COUNT(*)::int AS cnt FROM public.payment_attempts WHERE user_id = $1;',
  },
  {
    label: 'payment support record(s)',
    tableReg: 'public.payment_support_requests',
    sql: 'SELECT COUNT(*)::int AS cnt FROM public.payment_support_requests WHERE user_id = $1 OR resolved_by = $1;',
  },
  {
    label: 'refund record(s)',
    sql: 'SELECT COUNT(*)::int AS cnt FROM public.refunds WHERE processed_by_admin_id = $1;',
  },
  {
    label: 'audit log record(s)',
    sql: 'SELECT COUNT(*)::int AS cnt FROM public.audit_logs WHERE user_id = $1;',
  },
  {
    label: 'certificate record(s)',
    tableReg: 'public.certificates',
    sql: 'SELECT COUNT(*)::int AS cnt FROM public.certificates WHERE student_id = $1 OR issued_by = $1 OR revoked_by = $1;',
  },
  {
    label: 'announcement record(s)',
    tableReg: 'public.announcements',
    sql: 'SELECT COUNT(*)::int AS cnt FROM public.announcements WHERE created_by = $1;',
  },
  {
    label: 'learning resource upload(s)',
    tableReg: 'public.lesson_resources',
    sql: 'SELECT COUNT(*)::int AS cnt FROM public.lesson_resources WHERE uploaded_by = $1;',
  },
  {
    label: 'coupon reservation record(s)',
    tableReg: 'public.coupon_reservations',
    sql: 'SELECT COUNT(*)::int AS cnt FROM public.coupon_reservations WHERE user_id = $1;',
  },
  {
    label: 'payment reconciliation record(s)',
    tableReg: 'public.payment_reconciliation_exceptions',
    sql: 'SELECT COUNT(*)::int AS cnt FROM public.payment_reconciliation_exceptions WHERE resolved_by_admin = $1;',
  },
];

async function findInstructorBlockingReasons(
  client: QueryableClient,
  targetId: string
): Promise<string[]> {
  const blockingReasons: string[] = [];
  for (const chk of INSTRUCTOR_DEPENDENCY_CHECKS) {
    if (chk.tableReg) {
      const existsRes = await client.query<{ reg: string | null }>(
        'SELECT to_regclass($1)::text AS reg;',
        [chk.tableReg]
      );
      if (!existsRes.rows[0]?.reg) continue;
    }
    const res = await client.query<{ cnt: number }>(chk.sql, [targetId]);
    const count = Number(res.rows[0]?.cnt ?? 0);
    if (count > 0) {
      blockingReasons.push(`${count} ${chk.label}`);
    }
  }
  return blockingReasons;
}

export async function checkInstructorDeletionEligibilityAction(instructorId: string): Promise<{
  eligible: boolean;
  blockingReasons: string[];
  error?: string;
}> {
  const admin = await requireAdmin();
  const targetId = String(instructorId ?? '').trim();
  if (!targetId) {
    return { eligible: false, blockingReasons: [], error: 'Invalid instructor identifier.' };
  }
  if (targetId === admin.id) {
    return {
      eligible: false,
      blockingReasons: [],
      error: 'You cannot delete your own active administrator account.',
    };
  }

  try {
    const pool = requirePool();
    const targetRes = await pool.query<{ id: string; role: string }>(
      `SELECT id, role FROM public.users WHERE id = $1 LIMIT 1;`,
      [targetId]
    );
    const target = targetRes.rows[0];
    if (!target) {
      return { eligible: false, blockingReasons: [], error: 'Instructor account not found.' };
    }
    if (target.role === 'admin') {
      return {
        eligible: false,
        blockingReasons: [],
        error: 'Administrator accounts are protected and cannot be deleted.',
      };
    }
    if (target.role !== 'instructor') {
      return {
        eligible: false,
        blockingReasons: [],
        error: 'Only instructor accounts can be deleted from Faculty Management.',
      };
    }

    const blockingReasons = await findInstructorBlockingReasons(pool, targetId);
    if (blockingReasons.length > 0) {
      return {
        eligible: false,
        blockingReasons,
        error: `Cannot permanently delete this instructor because dependent records exist: ${blockingReasons.join(
          ', '
        )}. Deactivate the account instead to preserve historical data.`,
      };
    }
    return { eligible: true, blockingReasons: [] };
  } catch {
    return {
      eligible: false,
      blockingReasons: [],
      error: 'Unable to verify deletion eligibility right now. Please try again.',
    };
  }
}

export async function deleteAdminInstructorAction(instructorId: string): Promise<{
  success: boolean;
  error?: string;
  blockingReasons?: string[];
}> {
  const admin = await requireAdmin();
  const targetId = String(instructorId ?? '').trim();
  if (!targetId) {
    return { success: false, error: 'Invalid instructor identifier.' };
  }

  if (targetId === admin.id) {
    return { success: false, error: 'You cannot delete your own active administrator account.' };
  }

  let blockingReasons: string[] = [];

  try {
    let deletedInfo: { name: string; email: string } | null = null;

    await withTransaction(async (client) => {
      // Lock the target user row to prevent race conditions during dependency validation.
      const targetRes = await client.query<{ id: string; name: string; email: string; role: string }>(
        `SELECT id, name, email, role FROM public.users WHERE id = $1 FOR UPDATE;`,
        [targetId]
      );
      const target = targetRes.rows[0];
      if (!target) {
        throw new Error('NOT_FOUND');
      }
      if (target.role === 'admin') {
        throw new Error('PROTECTED_ADMIN');
      }
      if (target.role !== 'instructor') {
        throw new Error('NOT_INSTRUCTOR');
      }

      // Repeat all academic, financial, and audit dependency checks inside the locked transaction.
      blockingReasons = await findInstructorBlockingReasons(client, targetId);
      if (blockingReasons.length > 0) {
        throw new Error('HAS_DEPENDENCIES');
      }

      await client.query('DELETE FROM public.instructor_profiles WHERE user_id = $1;', [targetId]);
      await client.query('DELETE FROM public.users WHERE id = $1;', [targetId]);
      deletedInfo = { name: target.name, email: target.email };
    });

    if (deletedInfo) {
      logAuditAction(admin.id, 'INSTRUCTOR_DELETED', 'InstructorProfile', targetId, {
        deletedName: (deletedInfo as { name: string; email: string }).name,
        deletedEmail: (deletedInfo as { name: string; email: string }).email,
      });
    }

    revalidatePath('/admin/instructors');
    revalidatePath('/admin/courses');
    revalidatePath('/instructor');
    return { success: true };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '';
    const pgCode =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    if (msg === 'NOT_FOUND') {
      return { success: false, error: 'Instructor account not found.' };
    }
    if (msg === 'PROTECTED_ADMIN') {
      return { success: false, error: 'Administrator accounts are protected and cannot be deleted.' };
    }
    if (msg === 'NOT_INSTRUCTOR') {
      return { success: false, error: 'Only instructor accounts can be deleted from Faculty Management.' };
    }
    if (msg === 'HAS_DEPENDENCIES') {
      return {
        success: false,
        blockingReasons,
        error: `Cannot permanently delete this instructor because dependent records exist: ${blockingReasons.join(
          ', '
        )}. Deactivate the account instead to preserve historical data.`,
      };
    }
    if (pgCode === '23503') {
      return {
        success: false,
        error:
          'Deletion blocked by database integrity constraints because dependent records exist. Deactivate the account instead.',
      };
    }
    return { success: false, error: 'Failed to delete instructor account. Please try again.' };
  }
}
