import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  issueCertificateWithExecutor,
  reissueCertificateWithExecutor,
  verifyPublicCertificateWithExecutor,
} from '../src/lib/certificates/service.ts';

class InMemoryCertExecutor {
  users = [];
  courses = [];
  enrollments = [];
  progress = [];
  certificates = [];
  auditLogs = [];

  async query(text, values = []) {
    const sql = text.replace(/\s+/g, ' ').trim();

    if (sql.startsWith('SELECT id, name, is_active FROM public.users')) {
      const u = this.users.find((x) => x.id === values[0]);
      return { rows: u ? [u] : [], rowCount: u ? 1 : 0 };
    }

    if (sql.startsWith('SELECT id, title, certificate_eligible FROM public.courses')) {
      const c = this.courses.find((x) => x.id === values[0]);
      return { rows: c ? [c] : [], rowCount: c ? 1 : 0 };
    }

    if (sql.startsWith('SELECT id, status::text, expires_at FROM public.enrollments')) {
      const e = this.enrollments.find((x) => x.student_id === values[0] && x.course_id === values[1]);
      return { rows: e ? [e] : [], rowCount: e ? 1 : 0 };
    }

    if (sql.startsWith('SELECT progress_percentage, is_completed FROM public.course_progress')) {
      const p = this.progress.find((x) => x.student_id === values[0] && x.course_id === values[1]);
      return { rows: p ? [p] : [], rowCount: p ? 1 : 0 };
    }

    if (
      sql.startsWith("SELECT * FROM public.certificates WHERE student_id = $1 AND course_id = $2 AND status = 'issued'")
    ) {
      const c = this.certificates.find(
        (x) => x.student_id === values[0] && x.course_id === values[1] && x.status === 'issued'
      );
      return { rows: c ? [c] : [], rowCount: c ? 1 : 0 };
    }

    if (
      sql.startsWith("SELECT id FROM public.certificates WHERE student_id = $1 AND course_id = $2 AND status = 'issued'")
    ) {
      const c = this.certificates.find(
        (x) => x.student_id === values[0] && x.course_id === values[1] && x.status === 'issued'
      );
      return { rows: c ? [{ id: c.id }] : [], rowCount: c ? 1 : 0 };
    }

    if (sql.startsWith('SELECT * FROM public.certificates WHERE id = $1 FOR UPDATE')) {
      const c = this.certificates.find((x) => x.id === values[0]);
      return { rows: c ? [c] : [], rowCount: c ? 1 : 0 };
    }

    if (sql.startsWith('INSERT INTO public.certificates')) {
      const isReissue = sql.includes('reissued_from_certificate_id');
      const hasOnConflictDoNothing = sql.includes('ON CONFLICT DO NOTHING');
      const studentId = String(values[1]);
      const courseId = String(values[2]);
      const certNum = String(values[4]);
      const verCode = String(values[5]);

      const activeStudentCourseConflict = this.certificates.some(
        (x) => x.student_id === studentId && x.course_id === courseId && x.status === 'issued'
      );
      const codeCollision =
        this.forceNextCodeCollision ||
        this.certificates.some((x) => x.certificate_number === certNum || x.verification_code === verCode);

      if (activeStudentCourseConflict || codeCollision) {
        if (codeCollision) this.forceNextCodeCollision = false;
        if (hasOnConflictDoNothing) {
          return { rows: [], rowCount: 0 };
        }
        const err = new Error('unique constraint violation');
        err.code = '23505';
        throw err;
      }

      const row = {
        id: String(values[0]),
        student_id: studentId,
        course_id: courseId,
        enrollment_id: values[3] ? String(values[3]) : null,
        certificate_number: certNum,
        verification_code: verCode,
        student_name: String(values[6]),
        course_title: String(values[7]),
        accreditation_badge: String(values[8]),
        status: 'issued',
        issuance_mode: isReissue ? 'MANUAL' : values[9],
        manual_override_reason: values[isReissue ? 9 : 10] ? String(values[isReissue ? 9 : 10]) : null,
        issued_by: values[isReissue ? 10 : 11] ? String(values[isReissue ? 10 : 11]) : null,
        issued_at: new Date().toISOString(),
        revoked_at: null,
        revocation_reason: null,
        revoked_by: null,
        reissued_at: isReissue ? new Date().toISOString() : null,
        reissued_by: isReissue && values[10] ? String(values[10]) : null,
        reissued_from_certificate_id: isReissue && values[11] ? String(values[11]) : null,
      };
      this.certificates.push(row);
      return { rows: [row], rowCount: 1 };
    }

    if (sql.startsWith('INSERT INTO public.audit_logs')) {
      this.auditLogs.push({
        id: String(values[0]),
        action: String(values[2]),
        entityId: String(values[3]),
        metadata: JSON.parse(String(values[4])),
      });
      return { rows: [], rowCount: 1 };
    }

    if (
      sql.startsWith(
        'SELECT certificate_number, student_name, course_title, accreditation_badge, status, issued_at, revoked_at FROM public.certificates'
      )
    ) {
      const q = String(values[0]).toUpperCase();
      const matches = this.certificates
        .filter((c) => c.certificate_number.toUpperCase() === q || c.verification_code.toUpperCase() === q)
        .sort((a, b) => b.issued_at.localeCompare(a.issued_at));
      return { rows: matches[0] ? [matches[0]] : [], rowCount: matches[0] ? 1 : 0 };
    }

    throw new Error(`Unhandled SQL in mock: ${sql}`);
  }
}

async function runTests() {
  const db = new InMemoryCertExecutor();
  db.users.push(
    { id: 'stu_1', name: 'Asha Rao', email: 'asha@example.test', role: 'student', is_active: true },
    { id: 'stu_2', name: 'Vikram Nair', email: 'vikram@example.test', role: 'student', is_active: true },
    { id: 'adm_1', name: 'Admin User', email: 'admin@example.test', role: 'admin', is_active: true }
  );
  db.courses.push(
    { id: 'crs_1', title: 'Data Analytics with AI', certificate_eligible: true },
    { id: 'crs_inelig', title: 'Workshop Preview', certificate_eligible: false },
    { id: 'crs_2', title: 'Python for AI', certificate_eligible: true }
  );
  db.enrollments.push(
    { id: 'enr_1', student_id: 'stu_1', course_id: 'crs_1', status: 'active', expires_at: null, enrolled_at: '2026-01-01T00:00:00Z' },
    { id: 'enr_inelig', student_id: 'stu_1', course_id: 'crs_inelig', status: 'active', expires_at: null, enrolled_at: '2026-01-01T00:00:00Z' },
    { id: 'enr_refunded', student_id: 'stu_2', course_id: 'crs_1', status: 'refunded', expires_at: null, enrolled_at: '2026-01-01T00:00:00Z' },
    { id: 'enr_exp', student_id: 'stu_2', course_id: 'crs_2', status: 'active', expires_at: '2020-01-01T00:00:00Z', enrolled_at: '2019-01-01T00:00:00Z' }
  );
  db.progress.push(
    { student_id: 'stu_1', course_id: 'crs_1', progress_percentage: 80, is_completed: false },
    { student_id: 'stu_1', course_id: 'crs_inelig', progress_percentage: 100, is_completed: true },
    { student_id: 'stu_2', course_id: 'crs_1', progress_percentage: 100, is_completed: true },
    { student_id: 'stu_2', course_id: 'crs_2', progress_percentage: 100, is_completed: true }
  );

  // 1 & 2. No issuance below 100%, automatic issuance at 100%
  const below = await issueCertificateWithExecutor(db, {
    studentId: 'stu_1',
    courseId: 'crs_1',
    issuanceMode: 'AUTOMATIC',
    actorUserId: 'stu_1',
  });
  assert.equal(below.success, false);
  assert.equal(below.issued, false);

  // 3. No issuance for ineligible courses
  const inelig = await issueCertificateWithExecutor(db, {
    studentId: 'stu_1',
    courseId: 'crs_inelig',
    issuanceMode: 'AUTOMATIC',
    actorUserId: 'stu_1',
  });
  assert.equal(inelig.success, false);
  assert.match(inelig.error || '', /not marked eligible/i);

  // 4. No issuance for refunded/revoked/expired enrollments
  const refunded = await issueCertificateWithExecutor(db, {
    studentId: 'stu_2',
    courseId: 'crs_1',
    issuanceMode: 'AUTOMATIC',
    actorUserId: 'stu_2',
  });
  assert.equal(refunded.success, false);
  assert.match(refunded.error || '', /refunded/i);

  const expired = await issueCertificateWithExecutor(db, {
    studentId: 'stu_2',
    courseId: 'crs_2',
    issuanceMode: 'MANUAL',
    actorUserId: 'adm_1',
  });
  assert.equal(expired.success, false);
  assert.match(expired.error || '', /expired/i);

  // 5 & 6. Automatic issuance at 100%, idempotent on repeat and concurrent calls
  db.progress[0].progress_percentage = 100;
  db.progress[0].is_completed = true;
  const [auto1, auto2] = await Promise.all([
    issueCertificateWithExecutor(db, { studentId: 'stu_1', courseId: 'crs_1', issuanceMode: 'AUTOMATIC', actorUserId: 'stu_1' }),
    issueCertificateWithExecutor(db, { studentId: 'stu_1', courseId: 'crs_1', issuanceMode: 'AUTOMATIC', actorUserId: 'stu_1' }),
  ]);
  assert.equal(auto1.success, true);
  assert.equal(auto2.success, true);
  assert.equal(db.certificates.filter((c) => c.student_id === 'stu_1' && c.course_id === 'crs_1').length, 1);

  // 7 & 8. Admin manual issuance & override reason requirement
  db.enrollments = db.enrollments.filter((e) => e.id !== 'enr_exp');
  db.enrollments.push({
    id: 'enr_3',
    student_id: 'stu_2',
    course_id: 'crs_2',
    status: 'active',
    expires_at: null,
    enrolled_at: '2026-01-01T00:00:00Z',
  });
  db.progress = db.progress.map((p) =>
    p.student_id === 'stu_2' && p.course_id === 'crs_2'
      ? { ...p, progress_percentage: 40, is_completed: false }
      : p
  );
  const noReason = await issueCertificateWithExecutor(db, {
    studentId: 'stu_2',
    courseId: 'crs_2',
    issuanceMode: 'MANUAL',
    actorUserId: 'adm_1',
  });
  assert.equal(noReason.success, false);
  assert.match(noReason.error || '', /override reason/i);

  const manualOk = await issueCertificateWithExecutor(db, {
    studentId: 'stu_2',
    courseId: 'crs_2',
    issuanceMode: 'MANUAL',
    actorUserId: 'adm_1',
    manualOverrideReason: 'Completed offline executive cohort assessment',
  });
  assert.equal(manualOk.success, true);
  assert.equal(manualOk.certificate?.issuanceMode, 'MANUAL');

  // 11, 12, 14. Public verification, revocation invalidation, reissue preserving history, no PII leak
  const certNum = manualOk.certificate.certificateNumber;
  const pubValid = await verifyPublicCertificateWithExecutor(db, certNum);
  assert.equal(pubValid.status, 'valid');
  assert.equal(pubValid.studentEmail, undefined);
  assert.equal(pubValid.studentId, undefined);
  assert.equal(pubValid.enrollmentId, undefined);

  const target = db.certificates.find((c) => c.certificate_number === certNum);
  target.status = 'revoked';
  target.revoked_at = new Date().toISOString();
  target.revocation_reason = 'Data correction';

  const pubRevoked = await verifyPublicCertificateWithExecutor(db, certNum);
  assert.equal(pubRevoked.status, 'revoked');
  assert.equal(pubRevoked.revocationReason, undefined);

  // 16. Collision retry via ON CONFLICT DO NOTHING without aborting transaction
  db.users.push({ id: 'stu_3', name: 'Meera Iyer', email: 'meera@example.test', role: 'student', is_active: true });
  db.enrollments.push({ id: 'enr_4', student_id: 'stu_3', course_id: 'crs_1', status: 'active', expires_at: null, enrolled_at: '2026-01-01T00:00:00Z' });
  db.progress.push({ student_id: 'stu_3', course_id: 'crs_1', progress_percentage: 100, is_completed: true });
  db.forceNextCodeCollision = true;
  const retryOk = await issueCertificateWithExecutor(db, {
    studentId: 'stu_3',
    courseId: 'crs_1',
    issuanceMode: 'AUTOMATIC',
    actorUserId: 'stu_3',
  });
  assert.equal(retryOk.success, true);
  assert.equal(retryOk.issued, true);
  assert.equal(retryOk.certificate?.issuanceMode, 'AUTOMATIC');

  // 17. LEGACY classification & SAVEPOINT verification
  db.certificates.push({
    id: 'cert_legacy_1',
    student_id: 'stu_legacy',
    course_id: 'crs_1',
    enrollment_id: null,
    certificate_number: 'YSM-CERT-2025-LEGACY01',
    verification_code: 'LEGACY0001',
    student_name: 'Legacy Student',
    course_title: 'Data Analytics with AI',
    accreditation_badge: 'ISO 9001:2015 Certified',
    status: 'issued',
    issuance_mode: 'LEGACY',
    manual_override_reason: null,
    issued_by: 'adm_1',
    issued_at: '2025-12-01T00:00:00Z',
    revoked_at: null,
    revocation_reason: null,
    revoked_by: null,
    reissued_at: null,
    reissued_by: null,
    reissued_from_certificate_id: null,
  });
  db.users.push({ id: 'stu_legacy', name: 'Legacy Student', email: 'legacy@example.test', role: 'student', is_active: true });
  db.enrollments.push({ id: 'enr_leg', student_id: 'stu_legacy', course_id: 'crs_1', status: 'active', expires_at: null, enrolled_at: '2025-01-01T00:00:00Z' });
  db.progress.push({ student_id: 'stu_legacy', course_id: 'crs_1', progress_percentage: 100, is_completed: true });
  const legacyExisting = await issueCertificateWithExecutor(db, {
    studentId: 'stu_legacy',
    courseId: 'crs_1',
    issuanceMode: 'AUTOMATIC',
    actorUserId: 'stu_legacy',
  });
  assert.equal(legacyExisting.success, true);
  assert.equal(legacyExisting.alreadyExists, true);
  assert.equal(legacyExisting.certificate?.issuanceMode, 'LEGACY');

  const migrationSql = fs.readFileSync(
    path.resolve('supabase/migrations/20261225000001_certificate_lifecycle_hardening.sql'),
    'utf8'
  );
  assert.match(migrationSql, /DEFAULT 'LEGACY'/);
  assert.match(migrationSql, /ALTER COLUMN issuance_mode SET DEFAULT 'AUTOMATIC'/);
  assert.match(migrationSql, /'AUTOMATIC', 'MANUAL', 'LEGACY'/);

  const postgresSrc = fs.readFileSync(path.resolve('src/lib/db/postgres.ts'), 'utf8');
  assert.match(postgresSrc, /SAVEPOINT sp_auto_cert/);
  assert.match(postgresSrc, /ROLLBACK TO SAVEPOINT sp_auto_cert/);

  const publicVerifyClientSrc = fs.readFileSync(path.resolve('src/components/certificates/PublicVerifyClient.tsx'), 'utf8');
  assert.doesNotMatch(publicVerifyClientSrc, /revocationReason/);

  const reissued = await reissueCertificateWithExecutor(db, {
    certificateId: target.id,
    adminUserId: 'adm_1',
    reason: 'Reissued with corrected record',
  });
  assert.equal(reissued.success, true);
  assert.notEqual(reissued.certificate?.certificateNumber, certNum);
  assert.equal(db.certificates.filter((c) => c.student_id === 'stu_2' && c.course_id === 'crs_2').length, 2);
  assert.equal(db.certificates.filter((c) => c.student_id === 'stu_2' && c.course_id === 'crs_2' && c.status === 'issued').length, 1);

  // 9, 10, 13, 15. Static security & UI assertions
  const adminActionsSrc = fs.readFileSync(path.resolve('src/app/actions/admin.ts'), 'utf8');
  assert.match(adminActionsSrc, /export async function generateCertificateAction[\s\S]*?requireAdmin\(\)/);
  assert.match(adminActionsSrc, /export async function reissueCertificateAction[\s\S]*?requireAdmin\(\)/);
  assert.match(adminActionsSrc, /export async function revokeCertificateAction[\s\S]*?requireAdmin\(\)/);

  const studentCertPageSrc = fs.readFileSync(path.resolve('src/app/learning/certificates/page.tsx'), 'utf8');
  assert.doesNotMatch(studentCertPageSrc, /onClick=/);
  assert.match(studentCertPageSrc, /getCertificatesByStudentId\(user\.id\)/);

  const studentClientSrc = fs.readFileSync(path.resolve('src/components/learning/StudentCertificatesClient.tsx'), 'utf8');
  assert.match(studentClientSrc, /^'use client';/);
  assert.match(studentClientSrc, /certificates\.length === 0/);
  assert.match(studentClientSrc, /certificates\.map/);

  console.log('ALL_CERTIFICATE_LIFECYCLE_TESTS_PASSED (15/15)');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
