import crypto from 'node:crypto';
import type { PoolClient, QueryResult, QueryResultRow } from 'pg';
import type { Certificate } from '../db/schema.ts';

export type CertificateIssuanceMode = 'AUTOMATIC' | 'MANUAL';

export interface IssueCertificateParams {
  studentId: string;
  courseId: string;
  issuanceMode: CertificateIssuanceMode;
  actorUserId?: string;
  manualOverrideReason?: string;
  accreditationBadge?: string;
}

export interface IssueCertificateResult {
  success: boolean;
  issued: boolean;
  alreadyExists?: boolean;
  migrationPending?: boolean;
  certificate?: Certificate;
  error?: string;
}

export interface ReissueCertificateParams {
  certificateId: string;
  adminUserId: string;
  reason?: string;
}

export interface PublicCertificateVerificationResult {
  status: 'valid' | 'revoked' | 'not_found';
  certificateNumber?: string;
  studentName?: string;
  courseTitle?: string;
  accreditationBadge?: string;
  issuedAt?: string;
  revokedAt?: string;
}

export interface SqlExecutor {
  query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: unknown[]
  ): Promise<QueryResult<T>>;
}

function generateCertificateId(): string {
  return `cert_${crypto.randomBytes(8).toString('hex')}`;
}

export function generateCertificateNumber(year = new Date().getFullYear()): string {
  return `YSM-CERT-${year}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

export function generateVerificationCode(): string {
  return crypto.randomBytes(6).toString('hex').toUpperCase();
}

function mapCertificateRow(r: Record<string, unknown>): Certificate {
  return {
    id: String(r.id),
    certificateNumber: String(r.certificate_number),
    studentId: String(r.student_id),
    studentName: String(r.student_name),
    courseId: String(r.course_id),
    courseTitle: String(r.course_title),
    enrollmentId: r.enrollment_id ? String(r.enrollment_id) : undefined,
    issuanceMode:
      r.issuance_mode === 'MANUAL' ||
      r.issuance_mode === 'AUTOMATIC' ||
      r.issuance_mode === 'LEGACY'
        ? r.issuance_mode
        : undefined,
    manualOverrideReason: r.manual_override_reason
      ? String(r.manual_override_reason)
      : undefined,
    status: r.status === 'revoked' ? 'revoked' : 'issued',
    issuedAt: r.issued_at ? new Date(String(r.issued_at)).toISOString() : new Date().toISOString(),
    revokedAt: r.revoked_at ? new Date(String(r.revoked_at)).toISOString() : undefined,
    revocationReason: r.revocation_reason ? String(r.revocation_reason) : undefined,
    reissuedAt: r.reissued_at ? new Date(String(r.reissued_at)).toISOString() : undefined,
    reissuedFromCertificateId: r.reissued_from_certificate_id
      ? String(r.reissued_from_certificate_id)
      : undefined,
    verificationCode: String(r.verification_code),
    accreditationBadge: String(r.accreditation_badge || 'ISO 9001:2015 Certified'),
  };
}

function getPgErrorCode(err: unknown): string {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    return String((err as { code?: unknown }).code || '');
  }
  return '';
}

async function writeCertificateAuditLog(
  executor: SqlExecutor,
  actorUserId: string | undefined,
  action: string,
  certificateId: string,
  metadata: Record<string, unknown>
): Promise<void> {
  const id = `aud_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  await executor.query(
    `INSERT INTO public.audit_logs (id, user_id, action, entity_type, entity_id, metadata, timestamp)
     VALUES ($1, $2, $3, 'Certificate', $4, $5::jsonb, NOW())`,
    [id, actorUserId || null, action, certificateId, JSON.stringify(metadata)]
  );
}

/**
 * Shared transactional certificate issuance core.
 * Enforces student, course eligibility, valid unexpired enrollment, and completion/override rules.
 */
export async function issueCertificateWithExecutor(
  executor: SqlExecutor,
  params: IssueCertificateParams
): Promise<IssueCertificateResult> {
  const studentId = params.studentId.trim();
  const courseId = params.courseId.trim();

  if (!studentId || !courseId) {
    return { success: false, issued: false, error: 'Student and course are required.' };
  }

  // 1. Validate student
  const studentRes = await executor.query<{
    id: string;
    name: string;
    is_active: boolean;
  }>(
    `SELECT id, name, is_active FROM public.users WHERE id = $1 LIMIT 1`,
    [studentId]
  );
  if (studentRes.rows.length === 0) {
    return { success: false, issued: false, error: 'Student account not found.' };
  }
  const student = studentRes.rows[0];
  if (!student.is_active) {
    return { success: false, issued: false, error: 'Student account is inactive.' };
  }

  // 2. Validate course and certificate eligibility
  const courseRes = await executor.query<{
    id: string;
    title: string;
    certificate_eligible: boolean;
  }>(
    `SELECT id, title, certificate_eligible FROM public.courses WHERE id = $1 LIMIT 1`,
    [courseId]
  );
  if (courseRes.rows.length === 0) {
    return { success: false, issued: false, error: 'Course not found.' };
  }
  const course = courseRes.rows[0];
  if (course.certificate_eligible === false) {
    return {
      success: false,
      issued: false,
      error: 'This course is not marked eligible for certification.',
    };
  }

  // 3. Validate enrollment belongs to student & course and is active/completed & unexpired
  const enrRes = await executor.query<{
    id: string;
    status: string;
    expires_at: Date | string | null;
  }>(
    `SELECT id, status::text, expires_at
     FROM public.enrollments
     WHERE student_id = $1 AND course_id = $2
     ORDER BY enrolled_at DESC
     LIMIT 1`,
    [studentId, courseId]
  );
  if (enrRes.rows.length === 0) {
    return {
      success: false,
      issued: false,
      error: 'Student does not have an enrollment for this course.',
    };
  }
  const enrollment = enrRes.rows[0];
  if (enrollment.status !== 'active' && enrollment.status !== 'completed') {
    return {
      success: false,
      issued: false,
      error: `Certificate cannot be issued for an enrollment with status "${enrollment.status}".`,
    };
  }
  if (enrollment.expires_at && new Date(enrollment.expires_at).getTime() <= Date.now()) {
    return {
      success: false,
      issued: false,
      error: 'Certificate cannot be issued for an expired enrollment.',
    };
  }

  // 4. Server-verified completion check
  const cpRes = await executor.query<{
    progress_percentage: number;
    is_completed: boolean;
  }>(
    `SELECT progress_percentage, is_completed
     FROM public.course_progress
     WHERE student_id = $1 AND course_id = $2
     LIMIT 1`,
    [studentId, courseId]
  );
  const cp = cpRes.rows[0];
  const isCompleted = Boolean(cp?.is_completed) || Number(cp?.progress_percentage || 0) >= 100;

  const cleanOverrideReason = params.manualOverrideReason?.trim() || '';
  if (params.issuanceMode === 'AUTOMATIC' && !isCompleted) {
    return {
      success: false,
      issued: false,
      error: 'Automatic certificate issuance requires 100% server-verified course completion.',
    };
  }
  if (params.issuanceMode === 'MANUAL' && !isCompleted && cleanOverrideReason.length < 5) {
    return {
      success: false,
      issued: false,
      error:
        'A manual override reason (at least 5 characters) is required when the student has not reached 100% completion.',
    };
  }

  // 5. Check existing active certificate (idempotency)
  try {
    const existingRes = await executor.query<Record<string, unknown>>(
      `SELECT * FROM public.certificates
       WHERE student_id = $1 AND course_id = $2 AND status = 'issued'
       LIMIT 1`,
      [studentId, courseId]
    );
    if (existingRes.rows.length > 0) {
      const existingCert = mapCertificateRow(existingRes.rows[0]);
      if (params.issuanceMode === 'AUTOMATIC') {
        return {
          success: true,
          issued: false,
          alreadyExists: true,
          certificate: existingCert,
        };
      }
      return {
        success: false,
        issued: false,
        alreadyExists: true,
        certificate: existingCert,
        error: 'An active certificate has already been issued for this student and course.',
      };
    }
  } catch (err) {
    const code = getPgErrorCode(err);
    if (code === '42P01') {
      return {
        success: false,
        issued: false,
        migrationPending: true,
        error:
          'Pending migration: apply certificate migrations before issuing certificates.',
      };
    }
    throw err;
  }

  // 6. Insert new certificate with collision retry for generated numbers/codes
  const badge = params.accreditationBadge?.trim() || 'ISO 9001:2015 Certified';
  for (let attempt = 0; attempt < 3; attempt++) {
    const certId = generateCertificateId();
    const certNum = generateCertificateNumber();
    const verCode = generateVerificationCode();

    try {
      const insertRes = await executor.query<Record<string, unknown>>(
        `INSERT INTO public.certificates (
           id, student_id, course_id, enrollment_id, certificate_number, verification_code,
           student_name, course_title, accreditation_badge, status, issuance_mode,
           manual_override_reason, issued_by, issued_at, updated_at
         ) VALUES (
           $1, $2, $3, $4, $5, $6,
           $7, $8, $9, 'issued', $10,
           $11, $12, NOW(), NOW()
         )
         ON CONFLICT DO NOTHING
         RETURNING *`,
        [
          certId,
          studentId,
          courseId,
          enrollment.id,
          certNum,
          verCode,
          student.name,
          course.title,
          badge,
          params.issuanceMode,
          cleanOverrideReason || null,
          params.actorUserId || null,
        ]
      );

      if (insertRes.rows.length > 0) {
        const created = mapCertificateRow(insertRes.rows[0]);
        await writeCertificateAuditLog(
          executor,
          params.actorUserId || studentId,
          'CERTIFICATE_ISSUED',
          created.id,
          {
            studentId,
            courseId,
            enrollmentId: enrollment.id,
            certificateNumber: created.certificateNumber,
            issuanceMode: params.issuanceMode,
            manualOverrideReason: cleanOverrideReason || undefined,
          }
        );

        return { success: true, issued: true, certificate: created };
      }

      // ON CONFLICT DO NOTHING returned 0 rows without aborting the transaction.
      // Check if an active certificate already exists for (studentId, courseId).
      const concurrentRes = await executor.query<Record<string, unknown>>(
        `SELECT * FROM public.certificates
         WHERE student_id = $1 AND course_id = $2 AND status = 'issued'
         LIMIT 1`,
        [studentId, courseId]
      );
      if (concurrentRes.rows.length > 0) {
        const existingCert = mapCertificateRow(concurrentRes.rows[0]);
        if (params.issuanceMode === 'AUTOMATIC') {
          return {
            success: true,
            issued: false,
            alreadyExists: true,
            certificate: existingCert,
          };
        }
        return {
          success: false,
          issued: false,
          alreadyExists: true,
          certificate: existingCert,
          error: 'An active certificate has already been issued for this student and course.',
        };
      }

      // Otherwise treat the conflict as a generated certificate_number/verification_code collision and retry.
      continue;
    } catch (err) {
      const code = getPgErrorCode(err);
      if (code === '42P01' || code === '42703') {
        return {
          success: false,
          issued: false,
          migrationPending: true,
          error:
            'Pending migration: apply 20261224000000_admin_certificates_and_announcements.sql and 20261225000001_certificate_lifecycle_hardening.sql.',
        };
      }
      throw err;
    }
  }

  return {
    success: false,
    issued: false,
    error: 'Could not generate a unique certificate number. Please retry.',
  };
}

export async function issueCertificateService(
  params: IssueCertificateParams
): Promise<IssueCertificateResult> {
  const { getPool, withTransaction } = await import('@/lib/db/postgres');
  const pool = getPool();
  if (!pool) {
    return { success: false, issued: false, error: 'Database pool is not configured.' };
  }
  return await withTransaction(async (client: PoolClient) => {
    return await issueCertificateWithExecutor(client, params);
  });
}

export async function reissueCertificateWithExecutor(
  executor: SqlExecutor,
  params: ReissueCertificateParams
): Promise<IssueCertificateResult> {
  const certId = params.certificateId.trim();
  if (!certId) {
    return { success: false, issued: false, error: 'Certificate ID is required.' };
  }

  try {
    const oldRes = await executor.query<Record<string, unknown>>(
      `SELECT * FROM public.certificates WHERE id = $1 FOR UPDATE`,
      [certId]
    );
    if (oldRes.rows.length === 0) {
      return { success: false, issued: false, error: 'Original certificate not found.' };
    }
    const oldCert = mapCertificateRow(oldRes.rows[0]);
    if (oldCert.status !== 'revoked') {
      return {
        success: false,
        issued: false,
        error: 'Only revoked certificates can be reissued.',
      };
    }

    // Re-validate student, course, and enrollment
    const studentRes = await executor.query<{ id: string; name: string; is_active: boolean }>(
      `SELECT id, name, is_active FROM public.users WHERE id = $1 LIMIT 1`,
      [oldCert.studentId]
    );
    if (studentRes.rows.length === 0 || !studentRes.rows[0].is_active) {
      return { success: false, issued: false, error: 'Student account is missing or inactive.' };
    }

    const courseRes = await executor.query<{
      id: string;
      title: string;
      certificate_eligible: boolean;
    }>(
      `SELECT id, title, certificate_eligible FROM public.courses WHERE id = $1 LIMIT 1`,
      [oldCert.courseId]
    );
    if (courseRes.rows.length === 0 || courseRes.rows[0].certificate_eligible === false) {
      return {
        success: false,
        issued: false,
        error: 'Course is missing or not eligible for certification.',
      };
    }

    const enrRes = await executor.query<{
      id: string;
      status: string;
      expires_at: Date | string | null;
    }>(
      `SELECT id, status::text, expires_at
       FROM public.enrollments
       WHERE student_id = $1 AND course_id = $2
       ORDER BY enrolled_at DESC
       LIMIT 1`,
      [oldCert.studentId, oldCert.courseId]
    );
    if (enrRes.rows.length === 0) {
      return {
        success: false,
        issued: false,
        error: 'Student does not have an enrollment for this course.',
      };
    }
    const enrollment = enrRes.rows[0];
    if (enrollment.status !== 'active' && enrollment.status !== 'completed') {
      return {
        success: false,
        issued: false,
        error: `Cannot reissue certificate for enrollment with status "${enrollment.status}".`,
      };
    }
    if (enrollment.expires_at && new Date(enrollment.expires_at).getTime() <= Date.now()) {
      return {
        success: false,
        issued: false,
        error: 'Cannot reissue certificate for an expired enrollment.',
      };
    }

    const activeCheck = await executor.query<Record<string, unknown>>(
      `SELECT id FROM public.certificates
       WHERE student_id = $1 AND course_id = $2 AND status = 'issued'
       LIMIT 1`,
      [oldCert.studentId, oldCert.courseId]
    );
    if (activeCheck.rows.length > 0) {
      return {
        success: false,
        issued: false,
        alreadyExists: true,
        error: 'An active certificate already exists for this student and course.',
      };
    }

    const reason = params.reason?.trim() || 'Administrative reissue after revocation';
    const newId = generateCertificateId();
    const newNumber = generateCertificateNumber();
    const newCode = generateVerificationCode();

    const insertRes = await executor.query<Record<string, unknown>>(
      `INSERT INTO public.certificates (
         id, student_id, course_id, enrollment_id, certificate_number, verification_code,
         student_name, course_title, accreditation_badge, status, issuance_mode,
         manual_override_reason, issued_by, issued_at, reissued_at, reissued_by,
         reissued_from_certificate_id, updated_at
       ) VALUES (
         $1, $2, $3, $4, $5, $6,
         $7, $8, $9, 'issued', 'MANUAL',
         $10, $11, NOW(), NOW(), $11,
         $12, NOW()
       )
       RETURNING *`,
      [
        newId,
        oldCert.studentId,
        oldCert.courseId,
        enrollment.id,
        newNumber,
        newCode,
        studentRes.rows[0].name,
        courseRes.rows[0].title,
        oldCert.accreditationBadge,
        reason,
        params.adminUserId,
        oldCert.id,
      ]
    );

    const reissued = mapCertificateRow(insertRes.rows[0]);
    await writeCertificateAuditLog(
      executor,
      params.adminUserId,
      'CERTIFICATE_REISSUED',
      reissued.id,
      {
        previousCertificateId: oldCert.id,
        previousCertificateNumber: oldCert.certificateNumber,
        newCertificateNumber: reissued.certificateNumber,
        studentId: oldCert.studentId,
        courseId: oldCert.courseId,
        reason,
      }
    );

    return { success: true, issued: true, certificate: reissued };
  } catch (err) {
    const code = getPgErrorCode(err);
    if (code === '42P01' || code === '42703') {
      return {
        success: false,
        issued: false,
        migrationPending: true,
        error:
          'Pending migration: apply 20261225000001_certificate_lifecycle_hardening.sql to enable reissuance.',
      };
    }
    if (code === '23505') {
      return {
        success: false,
        issued: false,
        alreadyExists: true,
        error: 'Cannot reissue while an active certificate exists for this student and course.',
      };
    }
    throw err;
  }
}

export async function reissueCertificateService(
  params: ReissueCertificateParams
): Promise<IssueCertificateResult> {
  const { getPool, withTransaction } = await import('@/lib/db/postgres');
  const pool = getPool();
  if (!pool) {
    return { success: false, issued: false, error: 'Database pool is not configured.' };
  }
  return await withTransaction(async (client: PoolClient) => {
    return await reissueCertificateWithExecutor(client, params);
  });
}

export async function verifyPublicCertificateWithExecutor(
  executor: SqlExecutor,
  rawQuery: string
): Promise<PublicCertificateVerificationResult> {
  const normalized = rawQuery.trim().toUpperCase();
  if (!normalized || normalized.length > 64) {
    return { status: 'not_found' };
  }

  try {
    const res = await executor.query<{
      certificate_number: string;
      student_name: string;
      course_title: string;
      accreditation_badge: string;
      status: string;
      issued_at: Date | string;
      revoked_at: Date | string | null;
    }>(
      `SELECT certificate_number, student_name, course_title, accreditation_badge,
              status, issued_at, revoked_at
       FROM public.certificates
       WHERE UPPER(certificate_number) = $1 OR UPPER(verification_code) = $1
       ORDER BY issued_at DESC
       LIMIT 1`,
      [normalized]
    );

    if (res.rows.length === 0) {
      return { status: 'not_found' };
    }

    const row = res.rows[0];
    if (row.status === 'revoked') {
      return {
        status: 'revoked',
        certificateNumber: row.certificate_number,
        studentName: row.student_name,
        courseTitle: row.course_title,
        accreditationBadge: row.accreditation_badge,
        issuedAt: new Date(row.issued_at).toISOString(),
        revokedAt: row.revoked_at ? new Date(row.revoked_at).toISOString() : undefined,
      };
    }

    return {
      status: 'valid',
      certificateNumber: row.certificate_number,
      studentName: row.student_name,
      courseTitle: row.course_title,
      accreditationBadge: row.accreditation_badge,
      issuedAt: new Date(row.issued_at).toISOString(),
    };
  } catch (err) {
    const code = getPgErrorCode(err);
    if (code === '42P01') {
      return { status: 'not_found' };
    }
    throw err;
  }
}

export async function verifyPublicCertificate(
  rawQuery: string
): Promise<PublicCertificateVerificationResult> {
  const { getPool } = await import('@/lib/db/postgres');
  const pool = getPool();
  if (!pool) return { status: 'not_found' };
  return await verifyPublicCertificateWithExecutor(pool, rawQuery);
}
