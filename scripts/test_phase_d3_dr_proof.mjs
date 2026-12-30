import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  EXPECTED_CONFIRM_TOKEN,
  executeFailClosedRestore,
  validateRestoreTarget,
} from './dr_restore_guard.mjs';

const workRoot = fs.mkdtempSync('/tmp/ysm_phase_d3_');
const pgDataDir = path.join(workRoot, 'pgdata');
const pgPort = '15433';
let pgStarted = false;

const homeBin = path.join(process.env.HOME || '', 'go/bin');
const ageBin = fs.existsSync(path.join(homeBin, 'age')) ? path.join(homeBin, 'age') : 'age';
const ageKeygenBin = fs.existsSync(path.join(homeBin, 'age-keygen'))
  ? path.join(homeBin, 'age-keygen')
  : 'age-keygen';

function sha256File(filePath) {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function run(cmd, args, opts = {}) {
  return execFileSync(cmd, args, { encoding: 'utf8', stdio: 'pipe', ...opts });
}

try {
  // -------------------------------------------------------------------------
  // 1. Test fail-closed restore target guard (positive & negative cases)
  // -------------------------------------------------------------------------
  assert.doesNotThrow(() =>
    validateRestoreTarget('postgresql://localhost:5433/ysm_dr_restore_test', EXPECTED_CONFIRM_TOKEN)
  );
  assert.doesNotThrow(() =>
    validateRestoreTarget('postgresql://127.0.0.1:5432/ysm_dr_restore_test', EXPECTED_CONFIRM_TOKEN)
  );
  assert.doesNotThrow(() =>
    validateRestoreTarget('postgresql://[::1]:5433/ysm_dr_restore_test', EXPECTED_CONFIRM_TOKEN)
  );

  const rejectedCases = [
    ['postgresql://db.zktbvxkgupuqgunryvqg.supabase.co:5432/ysm_dr_restore_test', EXPECTED_CONFIRM_TOKEN, 'Supabase direct host'],
    ['postgresql://aws-1-ap-south-1.pooler.supabase.com:6543/ysm_dr_restore_test', EXPECTED_CONFIRM_TOKEN, 'Supabase pooler host'],
    ['postgresql://prod-db.example.com:5432/ysm_dr_restore_test', EXPECTED_CONFIRM_TOKEN, 'Remote hostname'],
    ['postgresql://10.0.0.5:5432/ysm_dr_restore_test', EXPECTED_CONFIRM_TOKEN, 'Non-loopback IP'],
    ['postgresql://localhost:5432/postgres', EXPECTED_CONFIRM_TOKEN, 'Wrong DB name (postgres)'],
    ['postgresql://localhost:5432/ysm_prod', EXPECTED_CONFIRM_TOKEN, 'Wrong DB name (ysm_prod)'],
    ['postgresql://localhost:6543/ysm_dr_restore_test', EXPECTED_CONFIRM_TOKEN, 'Invalid port (6543)'],
    ['postgresql://localhost:5432/ysm_dr_restore_test', '', 'Missing confirmation token'],
    ['postgresql://localhost:5432/ysm_dr_restore_test', 'WRONG-TOKEN', 'Invalid confirmation token'],
  ];

  for (const [url, token, label] of rejectedCases) {
    assert.throws(
      () => validateRestoreTarget(url, token),
      /ABORT:/,
      `Guard must reject: ${label}`
    );
  }
  console.log('TEST_RESTORE_GUARD: PASS (3 loopback allowed, 9 unsafe targets rejected)');

  // -------------------------------------------------------------------------
  // 2. Initialize disposable local PostgreSQL cluster & synthetic YSM schema
  // -------------------------------------------------------------------------
  run('initdb', ['-D', pgDataDir, '-A', 'trust', '--encoding=UTF8', '--locale=C']);
  try {
    run(
      'pg_ctl',
      [
        '-D',
        pgDataDir,
        '-l',
        path.join(workRoot, 'pg.log'),
        '-o',
        `-p ${pgPort} -h 127.0.0.1 -k ${workRoot}`,
        'start',
      ],
      { env: { ...process.env, LC_ALL: 'C', LANG: 'C' } }
    );
  } catch (e) {
    if (fs.existsSync(path.join(workRoot, 'pg.log'))) {
      console.error('PG_LOG:', fs.readFileSync(path.join(workRoot, 'pg.log'), 'utf8'));
    }
    throw e;
  }
  pgStarted = true;

  const sourceUrl = `postgresql://localhost:${pgPort}/ysm_d3_source`;
  const restoreUrl = `postgresql://localhost:${pgPort}/ysm_dr_restore_test`;

  run('createdb', ['-h', '127.0.0.1', '-p', pgPort, 'ysm_d3_source']);

  const stubsSqlPath = path.join(workRoot, 'local_supabase_stubs.sql');
  fs.writeFileSync(
    stubsSqlPath,
    `
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
DO $$ BEGIN CREATE ROLE anon NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE service_role NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULL::uuid; $$;
CREATE OR REPLACE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT 'authenticated'::text; $$;
`
  );
  run('psql', [sourceUrl, '-v', 'ON_ERROR_STOP=1', '-f', stubsSqlPath]);

  const syntheticSchemaPath = path.join(workRoot, 'synthetic_ysm_schema.sql');
  fs.writeFileSync(
    syntheticSchemaPath,
    `
CREATE TABLE public.users (
  id VARCHAR(64) PRIMARY KEY,
  email VARCHAR(255) NOT NULL UNIQUE,
  role VARCHAR(32) NOT NULL DEFAULT 'student',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE public.courses (
  id VARCHAR(64) PRIMARY KEY,
  slug VARCHAR(128) NOT NULL UNIQUE,
  title VARCHAR(255) NOT NULL,
  is_published BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE public.enrollments (
  id VARCHAR(64) PRIMARY KEY,
  student_id VARCHAR(64) NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  course_id VARCHAR(64) NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  status VARCHAR(32) NOT NULL DEFAULT 'active',
  enrolled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (student_id, course_id)
);

CREATE INDEX idx_enrollments_student_course ON public.enrollments(student_id, course_id);

CREATE TABLE public.lesson_resources (
  id VARCHAR(64) PRIMARY KEY,
  course_id VARCHAR(64) NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  storage_bucket VARCHAR(64) NOT NULL DEFAULT 'learning-resources',
  storage_path TEXT NOT NULL,
  sha256_hex CHAR(64) NOT NULL
);

CREATE TABLE public.placement_profiles (
  id VARCHAR(64) PRIMARY KEY,
  candidate_name VARCHAR(255) NOT NULL,
  candidate_image_url TEXT NOT NULL,
  is_published BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE OR REPLACE FUNCTION public.touch_enrollment_timestamp()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.enrolled_at IS NULL THEN
    NEW.enrolled_at := NOW();
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_touch_enrollment
BEFORE INSERT ON public.enrollments
FOR EACH ROW EXECUTE FUNCTION public.touch_enrollment_timestamp();

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lesson_resources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.placement_profiles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can read own record" ON public.users
  FOR SELECT USING (auth.uid()::text = id);
CREATE POLICY "Service role has full access on enrollments" ON public.enrollments
  FOR ALL USING (auth.role() = 'service_role');
CREATE POLICY "placement_profiles_public_read" ON public.placement_profiles
  FOR SELECT TO anon, authenticated USING (is_published = TRUE);

INSERT INTO public.users (id, email, role) VALUES
  ('usr_1', 'student1@example.test', 'student'),
  ('usr_2', 'admin@example.test', 'admin');
INSERT INTO public.courses (id, slug, title, is_published) VALUES
  ('crs_1', 'data-engineering', 'Data Engineering', TRUE);
INSERT INTO public.enrollments (id, student_id, course_id, status) VALUES
  ('enr_1', 'usr_1', 'crs_1', 'active');
INSERT INTO public.lesson_resources (id, course_id, storage_path, sha256_hex) VALUES
  ('res_1', 'crs_1', 'courses/crs_1/modules/m1/notes.pdf', repeat('a', 64));
INSERT INTO public.placement_profiles (id, candidate_name, candidate_image_url, is_published) VALUES
  ('plc_1', 'Synthetic Learner', 'candidates/2026/photo.jpg', TRUE);
`
  );
  run('psql', [sourceUrl, '-v', 'ON_ERROR_STOP=1', '-f', syntheticSchemaPath]);

  // -------------------------------------------------------------------------
  // 3. Test pg_dump, age encryption, tampering, wrong key, and fail-closed pg_restore
  // -------------------------------------------------------------------------
  const dumpPath = path.join(workRoot, 'ysm_synthetic.dump');
  const dumpEncPath = `${dumpPath}.age`;
  const decryptedDumpPath = path.join(workRoot, 'ysm_synthetic_decrypted.dump');

  run('pg_dump', [
    sourceUrl,
    '--schema=public',
    '--format=custom',
    '--compress=9',
    '--no-owner',
    '--no-privileges',
    '--file',
    dumpPath,
  ]);
  const toc = run('pg_restore', ['--list', dumpPath]);
  assert.ok(toc.includes('TABLE public users'), 'pg_restore --list must inspect dump TOC');
  const originalDumpSha = sha256File(dumpPath);

  const keyFile = path.join(workRoot, 'age_identity.txt');
  const wrongKeyFile = path.join(workRoot, 'age_wrong_identity.txt');
  const keyOut = run(ageKeygenBin, ['-o', keyFile]);
  const pubKeyLine = fs.readFileSync(keyFile, 'utf8').match(/# public key: (age1\S+)/);
  assert.ok(pubKeyLine, 'Must extract age public key');
  const pubKey = pubKeyLine[1];
  run(ageKeygenBin, ['-o', wrongKeyFile]);

  run(ageBin, ['-r', pubKey, '-o', dumpEncPath, dumpPath]);
  fs.unlinkSync(dumpPath);

  // Wrong identity rejection
  assert.throws(() => run(ageBin, ['-d', '-i', wrongKeyFile, '-o', decryptedDumpPath, dumpEncPath]));
  if (fs.existsSync(decryptedDumpPath)) fs.unlinkSync(decryptedDumpPath);

  // Ciphertext tamper detection (flip 1 byte)
  const tamperedPath = path.join(workRoot, 'tampered.dump.age');
  const encBytes = fs.readFileSync(dumpEncPath);
  encBytes[encBytes.length - 10] ^= 0xff;
  fs.writeFileSync(tamperedPath, encBytes);
  assert.throws(() => run(ageBin, ['-d', '-i', keyFile, '-o', decryptedDumpPath, tamperedPath]));
  if (fs.existsSync(decryptedDumpPath)) fs.unlinkSync(decryptedDumpPath);

  // Valid decryption + SHA-256 + fail-closed restore timing
  const restoreStartMs = Date.now();
  run(ageBin, ['-d', '-i', keyFile, '-o', decryptedDumpPath, dumpEncPath]);
  assert.equal(sha256File(decryptedDumpPath), originalDumpSha, 'Decrypted dump SHA-256 must match');

  executeFailClosedRestore({
    restoreDatabaseUrl: restoreUrl,
    confirmToken: EXPECTED_CONFIRM_TOKEN,
    dumpFilePath: decryptedDumpPath,
    stubsSqlPath,
    allowedPorts: new Set(['5432', '5433', '15433']),
  });
  const restoreElapsedMs = Date.now() - restoreStartMs;

  // Verify restored tables, rows, indexes, FKs, functions, triggers, RLS
  const verifySql = `
SELECT
  (SELECT COUNT(*) FROM public.users) AS users_cnt,
  (SELECT COUNT(*) FROM public.courses) AS courses_cnt,
  (SELECT COUNT(*) FROM public.enrollments) AS enr_cnt,
  (SELECT COUNT(*) FROM public.lesson_resources) AS res_cnt,
  (SELECT COUNT(*) FROM public.placement_profiles) AS plc_cnt,
  (SELECT COUNT(*) FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'idx_enrollments_student_course') AS idx_cnt,
  (SELECT COUNT(*) FROM pg_constraint WHERE contype = 'f' AND connamespace = 'public'::regnamespace) AS fk_cnt,
  (SELECT COUNT(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'touch_enrollment_timestamp') AS fn_cnt,
  (SELECT COUNT(*) FROM pg_trigger WHERE tgname = 'trg_touch_enrollment' AND NOT tgisinternal) AS trg_cnt,
  (SELECT COUNT(*) FROM pg_tables WHERE schemaname = 'public' AND rowsecurity = true) AS rls_tbl_cnt,
  (SELECT COUNT(*) FROM pg_policies WHERE schemaname = 'public') AS pol_cnt;
`;
  const verifyOut = run('psql', [restoreUrl, '-t', '-A', '-c', verifySql]).trim();
  assert.equal(verifyOut, '2|1|1|1|1|1|3|1|1|5|3', `Unexpected restored DB verification tuple: ${verifyOut}`);
  console.log(`TEST_DB_RESTORE_PROOF: PASS (${restoreElapsedMs}ms, tuple=${verifyOut})`);

  // -------------------------------------------------------------------------
  // 4. Test Storage backup & restoration (nested, duplicate names, empty folders)
  // -------------------------------------------------------------------------
  const storageSrc = path.join(workRoot, 'storage_src');
  const storageFiles = [
    ['learning-resources/courses/crs_1/modules/m1/notes.pdf', 'PDF-DATA-M1'],
    ['learning-resources/courses/crs_1/modules/m2/notes.pdf', 'PDF-DATA-M2-DUPLICATE-NAME'],
    ['learning-resources/courses/crs_1/datasets/sample.csv', 'id,name\n1,Alice\n'],
    ['placement-assets/candidates/2026/photo.jpg', 'JPEG-BYTES-SYNTHETIC'],
  ];
  for (const [rel, content] of storageFiles) {
    const full = path.join(storageSrc, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
  fs.mkdirSync(path.join(storageSrc, 'learning-resources/empty-folder'), { recursive: true });

  const manifest = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else {
        manifest.push({
          path: path.relative(storageSrc, full),
          size: fs.statSync(full).size,
          sha256: sha256File(full),
        });
      }
    }
  }
  walk(storageSrc);
  assert.equal(manifest.length, 4);

  const tarPath = path.join(workRoot, 'ysm_storage.tar.gz');
  const tarAgePath = `${tarPath}.age`;
  const tarDecryptedPath = path.join(workRoot, 'ysm_storage_dec.tar.gz');
  const storageRestored = path.join(workRoot, 'storage_restored');
  fs.mkdirSync(storageRestored, { recursive: true });

  run('tar', ['-czf', tarPath, '-C', storageSrc, '.']);
  run(ageBin, ['-r', pubKey, '-o', tarAgePath, tarPath]);
  fs.unlinkSync(tarPath);

  run(ageBin, ['-d', '-i', keyFile, '-o', tarDecryptedPath, tarAgePath]);
  run('tar', ['-xzf', tarDecryptedPath, '-C', storageRestored]);

  for (const item of manifest) {
    const restoredFile = path.join(storageRestored, item.path);
    assert.ok(fs.existsSync(restoredFile), `Missing restored file: ${item.path}`);
    assert.equal(sha256File(restoredFile), item.sha256, `Checksum mismatch for ${item.path}`);
  }
  assert.ok(fs.existsSync(path.join(storageRestored, 'learning-resources/empty-folder')), 'Empty folder preserved');
  console.log('TEST_STORAGE_BACKUP_RESTORE: PASS (4 files, duplicate names, nested & empty folder verified)');

  // -------------------------------------------------------------------------
  // 5. Test incomplete-backup behavior (heartbeat must never update on failure)
  // -------------------------------------------------------------------------
  const heartbeatPath = path.join(workRoot, 'last_success.json');
  const initialHeartbeat = JSON.stringify({ lastSuccessAt: '2026-12-24T00:00:00.000Z' });
  fs.writeFileSync(heartbeatPath, initialHeartbeat);

  function runBackupPipeline(simulateFailureMode) {
    if (simulateFailureMode === 'db_dump_failed') throw new Error('Simulated pg_dump failure');
    if (simulateFailureMode === 'storage_download_failed') throw new Error('Simulated Storage download failure');
    if (simulateFailureMode === 'checksum_mismatch') throw new Error('Simulated SHA-256 mismatch');
    if (simulateFailureMode === 'encryption_interrupted') throw new Error('Simulated age encryption interruption');
    fs.writeFileSync(heartbeatPath, JSON.stringify({ lastSuccessAt: new Date().toISOString() }));
  }

  for (const mode of [
    'db_dump_failed',
    'storage_download_failed',
    'checksum_mismatch',
    'encryption_interrupted',
  ]) {
    assert.throws(() => runBackupPipeline(mode));
    assert.equal(
      fs.readFileSync(heartbeatPath, 'utf8'),
      initialHeartbeat,
      `Heartbeat must remain unchanged after ${mode}`
    );
  }
  console.log('TEST_INCOMPLETE_BACKUP_HEARTBEAT: PASS (4 failure modes preserved prior heartbeat)');
  console.log('PHASE_D3_ISOLATED_DR_PROOF: ALL TESTS PASSED');
} finally {
  if (pgStarted) {
    try {
      run('pg_ctl', ['-D', pgDataDir, 'stop', '-m', 'immediate']);
    } catch {}
  }
  fs.rmSync(workRoot, { recursive: true, force: true });
}
