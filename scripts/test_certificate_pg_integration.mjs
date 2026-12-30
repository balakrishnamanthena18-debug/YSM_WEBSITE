import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { Pool } from 'pg';

const repoRoot = path.resolve('.');
registerHooks({
  resolve(specifier, context, nextResolve) {
    let target = specifier;
    if (target.startsWith('@/')) {
      target = path.join(repoRoot, 'src', target.slice(2));
    } else if (
      (target.startsWith('./') || target.startsWith('../')) &&
      context.parentURL?.startsWith('file://')
    ) {
      target = path.resolve(path.dirname(new URL(context.parentURL).pathname), target);
    }
    if (target.startsWith('/') && !path.extname(target) && fs.existsSync(`${target}.ts`)) {
      return nextResolve(pathToFileURL(`${target}.ts`).href, context);
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.startsWith('file://') && url.endsWith('.ts')) {
      const source = fs.readFileSync(new URL(url), 'utf8');
      const transpiled = ts.transpileModule(source, {
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          esModuleInterop: true,
        },
        fileName: new URL(url).pathname,
      });
      return { format: 'module', source: transpiled.outputText, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

const {
  issueCertificateWithExecutor,
  reissueCertificateWithExecutor,
  verifyPublicCertificateWithExecutor,
} = await import('../src/lib/certificates/service.ts');

const ALLOWED_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
const DB_NAME = 'ysm_cert_integration_test';
const PG_PORT = '15434';
const workRoot = fs.mkdtempSync('/tmp/ysm_cert_int_');
const pgDataDir = path.join(workRoot, 'pgdata');
const pgSocketDir = path.join(workRoot, 'sock');
let pgStarted = false;

function assertLoopbackDatabaseUrl(urlString) {
  const parsed = new URL(urlString);
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error(`ABORT: Invalid protocol ${parsed.protocol}`);
  }
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_HOSTS.has(host) || host.includes('supabase')) {
    throw new Error(`ABORT: Non-loopback or Supabase host rejected: ${parsed.hostname}`);
  }
  const dbName = parsed.pathname.replace(/^\//, '');
  if (dbName !== DB_NAME) {
    throw new Error(`ABORT: Expected database "${DB_NAME}", got "${dbName}"`);
  }
  return { host, port: parsed.port || '5432', dbName };
}

function run(cmd, args, opts = {}) {
  return execFileSync(cmd, args, {
    encoding: 'utf8',
    stdio: 'pipe',
    env: { ...process.env, LC_ALL: 'C', LANG: 'C' },
    ...opts,
  });
}

async function main() {
  // Negative guard assertions
  assert.throws(() =>
    assertLoopbackDatabaseUrl(`postgresql://db.zktbvxkgupuqgunryvqg.supabase.co:5432/${DB_NAME}`)
  );
  assert.throws(() =>
    assertLoopbackDatabaseUrl(`postgresql://aws-1-ap-south-1.pooler.supabase.com:6543/${DB_NAME}`)
  );
  assert.throws(() => assertLoopbackDatabaseUrl(`postgresql://10.0.0.5:5432/${DB_NAME}`));

  const localUrl = `postgresql://postgres@127.0.0.1:${PG_PORT}/${DB_NAME}`;
  const identity = assertLoopbackDatabaseUrl(localUrl);
  console.log(`ISOLATION_VERIFIED: host=${identity.host} port=${identity.port} db=${identity.dbName}`);

  // Initialize and start disposable local PostgreSQL cluster
  fs.mkdirSync(pgSocketDir, { recursive: true });
  run('initdb', ['-D', pgDataDir, '-U', 'postgres', '-A', 'trust', '--encoding=UTF8', '--locale=C']);
  try {
    run('pg_ctl', [
      '-D',
      pgDataDir,
      '-l',
      path.join(workRoot, 'postgres.log'),
      '-o',
      `-p ${PG_PORT} -h 127.0.0.1 -k ${pgSocketDir}`,
      'start',
    ]);
  } catch (err) {
    const logPath = path.join(workRoot, 'postgres.log');
    if (fs.existsSync(logPath)) {
      console.error('POSTGRES_LOG:', fs.readFileSync(logPath, 'utf8'));
    }
    throw err;
  }
  pgStarted = true;

  run('createdb', ['-h', '127.0.0.1', '-p', PG_PORT, '-U', 'postgres', DB_NAME]);

  // Point in-process pool strictly at disposable local PostgreSQL
  process.env.DATABASE_URL = localUrl;
  delete process.env.DIRECT_DATABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;

  const pool = new Pool({ connectionString: localUrl, ssl: false });
  globalThis._pgPool = pool;
  globalThis._pgPoolUrl = localUrl;

  try {
    // Create Supabase role & auth schema stubs for RLS testing
    await pool.query(`
      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULL::uuid; $$;
      CREATE OR REPLACE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_user::text; $$;
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          CREATE ROLE anon NOLOGIN;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          CREATE ROLE authenticated NOLOGIN;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          CREATE ROLE service_role NOLOGIN BYPASSRLS;
        END IF;
      END $$;
      GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;
    `);

    // Apply migrations in chronological order:
    // 1. Base production schema
    const migBase = fs.readFileSync(
      path.resolve('supabase/migrations/20261127000000_ysm_lms_production_schema.sql'),
      'utf8'
    );
    await pool.query(migBase);
    console.log('APPLIED_MIGRATION: 20261127000000_ysm_lms_production_schema.sql');

    // 2. Certificates base table
    const migCertBase = fs.readFileSync(
      path.resolve('supabase/migrations/20261224000000_admin_certificates_and_announcements.sql'),
      'utf8'
    );
    await pool.query(migCertBase);
    console.log('APPLIED_MIGRATION: 20261224000000_admin_certificates_and_announcements.sql');

    // Seed synthetic baseline entities
    await pool.query(`
      INSERT INTO public.users (id, email, password_hash, salt, name, role, is_active)
      VALUES
        ('stu_legacy', 'legacy.student@example.test', 'hash', 'salt', 'Legacy Student', 'student', TRUE),
        ('stu_auto', 'auto.student@example.test', 'hash', 'salt', 'Auto Student', 'student', TRUE),
        ('adm_test', 'admin.test@example.test', 'hash', 'salt', 'Admin Tester', 'admin', TRUE);

      INSERT INTO public.course_categories (id, slug, name, display_order, is_active)
      VALUES ('cat_test', 'test-cat', 'Test Category', 1, TRUE);

      INSERT INTO public.courses (
        id, slug, title, category_id, category_slug, category_name,
        duration, training_mode, description, thumbnail_url, banner_url,
        instructor_id, instructor_name, price, discount_price, certificate_eligible, status
      )
      VALUES
        ('crs_elig', 'data-analytics-test', 'Data Analytics Test', 'cat_test', 'test-cat', 'Test Category', '8 Weeks', 'Self-Paced', 'Desc', '/thumb.png', '/banner.png', 'adm_test', 'Admin Tester', 1000, 500, TRUE, 'published'),
        ('crs_inelig', 'workshop-test', 'Workshop Test', 'cat_test', 'test-cat', 'Test Category', '2 Weeks', 'Self-Paced', 'Desc', '/thumb.png', '/banner.png', 'adm_test', 'Admin Tester', 1000, 500, FALSE, 'published');

      INSERT INTO public.course_sections (id, course_id, title, display_order)
      VALUES ('sec_1', 'crs_elig', 'Module 1', 1);

      INSERT INTO public.lessons (id, course_id, section_id, title, duration_seconds, display_order, is_required)
      VALUES
        ('les_1', 'crs_elig', 'sec_1', 'Lesson 1', 600, 1, TRUE),
        ('les_2', 'crs_elig', 'sec_1', 'Lesson 2', 600, 2, TRUE);

      INSERT INTO public.enrollments (id, student_id, course_id, delivery_type, source, status)
      VALUES
        ('enr_legacy', 'stu_legacy', 'crs_elig', 'RECORDED_SELF_PACED', 'manual_admin', 'active'),
        ('enr_auto', 'stu_auto', 'crs_elig', 'RECORDED_SELF_PACED', 'purchase', 'active'),
        ('enr_inelig', 'stu_auto', 'crs_inelig', 'RECORDED_SELF_PACED', 'purchase', 'active');
    `);

    // TEST 1 (Part A): Insert historical certificate BEFORE hardening migration
    await pool.query(`
      INSERT INTO public.certificates (
        id, student_id, course_id, certificate_number, verification_code,
        student_name, course_title, issued_by
      ) VALUES (
        'cert_hist_1', 'stu_legacy', 'crs_elig', 'YSM-CERT-2025-HIST0001', 'HISTCODE01',
        'Legacy Student', 'Data Analytics Test', 'adm_test'
      );
    `);

    // 3. Apply hardening migration
    const migHardening = fs.readFileSync(
      path.resolve('supabase/migrations/20261225000001_certificate_lifecycle_hardening.sql'),
      'utf8'
    );
    await pool.query(migHardening);
    console.log('APPLIED_MIGRATION: 20261225000001_certificate_lifecycle_hardening.sql');

    // TEST 1 (Part B): Verify LEGACY backfill & AUTOMATIC future default
    const histRes = await pool.query(
      `SELECT issuance_mode FROM public.certificates WHERE id = 'cert_hist_1'`
    );
    assert.equal(histRes.rows[0].issuance_mode, 'LEGACY');

    await pool.query(`
      INSERT INTO public.certificates (
        id, student_id, course_id, certificate_number, verification_code,
        student_name, course_title
      ) VALUES (
        'cert_def_tmp', 'stu_legacy', 'crs_inelig', 'YSM-CERT-2026-DEFA0001', 'DEFACODE01',
        'Legacy Student', 'Workshop Test'
      );
    `);
    const defRes = await pool.query(
      `SELECT issuance_mode FROM public.certificates WHERE id = 'cert_def_tmp'`
    );
    assert.equal(defRes.rows[0].issuance_mode, 'AUTOMATIC');
    await pool.query(`DELETE FROM public.certificates WHERE id = 'cert_def_tmp'`);
    console.log('PASS [TEST 1]: Historical certificate classified LEGACY; new default is AUTOMATIC');

    // TEST 2: Concurrent automatic issuance via pgMarkLessonCompleteTransactional
    const { pgMarkLessonCompleteTransactional } = await import('../src/lib/db/postgres.ts');
    await pgMarkLessonCompleteTransactional('stu_auto', 'crs_elig', 'les_1');
    const [cp1, cp2] = await Promise.all([
      pgMarkLessonCompleteTransactional('stu_auto', 'crs_elig', 'les_2'),
      pgMarkLessonCompleteTransactional('stu_auto', 'crs_elig', 'les_2'),
    ]);
    assert.equal(cp1.isCompleted, true);
    assert.equal(cp1.progressPercentage, 100);
    assert.equal(cp2.isCompleted, true);
    assert.equal(cp2.progressPercentage, 100);

    const autoCerts = await pool.query(
      `SELECT id, certificate_number, issuance_mode, enrollment_id, status
       FROM public.certificates
       WHERE student_id = 'stu_auto' AND course_id = 'crs_elig'`
    );
    assert.equal(autoCerts.rows.length, 1);
    assert.equal(autoCerts.rows[0].issuance_mode, 'AUTOMATIC');
    assert.equal(autoCerts.rows[0].enrollment_id, 'enr_auto');
    assert.equal(autoCerts.rows[0].status, 'issued');

    const auditRows = await pool.query(
      `SELECT id, action FROM public.audit_logs WHERE entity_id = $1 AND action = 'CERTIFICATE_ISSUED'`,
      [autoCerts.rows[0].id]
    );
    assert.equal(auditRows.rows.length, 1);
    console.log('PASS [TEST 2]: Concurrent automatic issuance is idempotent with 1 cert, 1 audit log, and no 25P02');

    // TEST 3: Eligibility rejections (refunded, expired, ineligible course)
    await pool.query(`
      INSERT INTO public.users (id, email, password_hash, salt, name, role, is_active)
      VALUES
        ('stu_ref', 'ref@example.test', 'hash', 'salt', 'Refunded Student', 'student', TRUE),
        ('stu_exp', 'exp@example.test', 'hash', 'salt', 'Expired Student', 'student', TRUE);

      INSERT INTO public.enrollments (id, student_id, course_id, delivery_type, source, status, expires_at)
      VALUES
        ('enr_ref', 'stu_ref', 'crs_elig', 'RECORDED_SELF_PACED', 'purchase', 'suspended', NULL),
        ('enr_exp', 'stu_exp', 'crs_elig', 'RECORDED_SELF_PACED', 'purchase', 'active', '2020-01-01T00:00:00Z');

      INSERT INTO public.course_progress (id, enrollment_id, student_id, course_id, completed_lessons_count, total_lessons_count, progress_percentage, is_completed)
      VALUES
        ('cp_ref', 'enr_ref', 'stu_ref', 'crs_elig', 2, 2, 100, TRUE),
        ('cp_exp', 'enr_exp', 'stu_exp', 'crs_elig', 2, 2, 100, TRUE),
        ('cp_inelig', 'enr_inelig', 'stu_auto', 'crs_inelig', 1, 1, 100, TRUE);
    `);

    const refRes = await issueCertificateWithExecutor(pool, {
      studentId: 'stu_ref',
      courseId: 'crs_elig',
      issuanceMode: 'AUTOMATIC',
      actorUserId: 'stu_ref',
    });
    assert.equal(refRes.success, false);
    assert.match(refRes.error || '', /suspended/i);

    const expRes = await issueCertificateWithExecutor(pool, {
      studentId: 'stu_exp',
      courseId: 'crs_elig',
      issuanceMode: 'MANUAL',
      actorUserId: 'adm_test',
    });
    assert.equal(expRes.success, false);
    assert.match(expRes.error || '', /expired/i);

    const ineligRes = await issueCertificateWithExecutor(pool, {
      studentId: 'stu_auto',
      courseId: 'crs_inelig',
      issuanceMode: 'AUTOMATIC',
      actorUserId: 'stu_auto',
    });
    assert.equal(ineligRes.success, false);
    assert.match(ineligRes.error || '', /not marked eligible/i);
    console.log('PASS [TEST 3]: Refunded, expired, and ineligible-course issuance rejected');

    // TEST 4: Revocation & Public Verification Privacy
    const issuedCert = autoCerts.rows[0];
    await pool.query(
      `UPDATE public.certificates
       SET status = 'revoked', revoked_at = NOW(), revocation_reason = 'Confidential chargeback note', revoked_by = 'adm_test'
       WHERE id = $1`,
      [issuedCert.id]
    );
    const pubRevoked = await verifyPublicCertificateWithExecutor(pool, issuedCert.certificate_number);
    assert.equal(pubRevoked.status, 'revoked');
    assert.equal(pubRevoked.certificateNumber, issuedCert.certificate_number);
    assert.equal(pubRevoked.studentName, 'Auto Student');
    assert.equal(pubRevoked.revocationReason, undefined);
    assert.equal(pubRevoked.studentEmail, undefined);
    assert.equal(pubRevoked.studentId, undefined);
    assert.equal(pubRevoked.enrollmentId, undefined);
    console.log('PASS [TEST 4]: Revocation reflected publicly without leaking revocationReason or PII');

    // TEST 5: Reissue & Partial Unique Index enforcement
    const client = await pool.connect();
    let reissuedCert;
    try {
      await client.query('BEGIN');
      const reissueRes = await reissueCertificateWithExecutor(client, {
        certificateId: issuedCert.id,
        adminUserId: 'adm_test',
        reason: 'Approved reissue after verification',
      });
      await client.query('COMMIT');
      assert.equal(reissueRes.success, true);
      reissuedCert = reissueRes.certificate;
    } finally {
      client.release();
    }

    const allAutoCerts = await pool.query(
      `SELECT id, status, reissued_from_certificate_id FROM public.certificates WHERE student_id = 'stu_auto' AND course_id = 'crs_elig'`
    );
    assert.equal(allAutoCerts.rows.length, 2);
    assert.equal(allAutoCerts.rows.filter((r) => r.status === 'revoked').length, 1);
    assert.equal(allAutoCerts.rows.filter((r) => r.status === 'issued').length, 1);
    assert.equal(reissuedCert.reissuedFromCertificateId, issuedCert.id);

    // Confirm partial unique index rejects second active certificate for same (student_id, course_id)
    await assert.rejects(
      async () => {
        await pool.query(`
          INSERT INTO public.certificates (
            id, student_id, course_id, certificate_number, verification_code,
            student_name, course_title, status
          ) VALUES (
            'cert_dup_active', 'stu_auto', 'crs_elig', 'YSM-CERT-2026-DUPA0001', 'DUPCODE01',
            'Auto Student', 'Data Analytics Test', 'issued'
          );
        `);
      },
      (err) => err.code === '23505' && String(err.constraint || '').includes('uq_certificates_active_student_course')
    );
    console.log('PASS [TEST 5]: Reissue preserves revoked record and partial unique index blocks duplicate active certs');

    // TEST 6: RLS default-deny for anon and authenticated roles
    for (const role of ['anon', 'authenticated']) {
      const rlsClient = await pool.connect();
      try {
        await rlsClient.query('BEGIN');
        await rlsClient.query(`SET LOCAL ROLE ${role}`);
        await assert.rejects(
          async () => {
            await rlsClient.query(`SELECT * FROM public.certificates`);
          },
          (err) => err.code === '42501'
        );
        await rlsClient.query('ROLLBACK');

        await rlsClient.query('BEGIN');
        await rlsClient.query(`SET LOCAL ROLE ${role}`);
        await assert.rejects(
          async () => {
            await rlsClient.query(`
              INSERT INTO public.certificates (
                id, student_id, course_id, certificate_number, verification_code,
                student_name, course_title
              ) VALUES ('c_rls', 'stu_auto', 'crs_elig', 'N1', 'C1', 'X', 'Y')
            `);
          },
          (err) => err.code === '42501'
        );
        await rlsClient.query('ROLLBACK');
      } finally {
        rlsClient.release();
      }
    }
    console.log('PASS [TEST 6]: RLS default-deny verified for anon and authenticated roles (42501)');
    console.log('ALL_ISOLATED_PG_CERTIFICATE_INTEGRATION_TESTS_PASSED (6/6)');
  } finally {
    globalThis._pgPool = undefined;
    globalThis._pgPoolUrl = undefined;
    await pool.end().catch(() => {});
  }
}

try {
  await main();
} finally {
  if (pgStarted) {
    try {
      run('pg_ctl', ['-D', pgDataDir, 'stop', '-m', 'immediate']);
    } catch {
      // ignore stop error
    }
  }
  fs.rmSync(workRoot, { recursive: true, force: true });
  console.log(`CLEANUP_COMPLETE: removed ${workRoot}`);
}
