import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  encryptFileWithAge,
  resolveAgeBinary,
  validatePublicAgeRecipient,
} from './backup/encryption.mjs';
import { verifyStorageManifestFiles } from './backup/integrity.mjs';
import { sendBackupNotification } from './backup/notify.mjs';
import { withRetry } from './backup/retry.mjs';
import { buildDedupBlobKey, buildGfsPaths, classifyGfsTier } from './backup/retention.mjs';
import { executeBackupRun } from './backup/runner.mjs';
import {
  acquireRunLock,
  assertSafeRelativePath,
  redactSecrets,
  releaseRunLock,
  resolveContainedPath,
} from './backup/security.mjs';
import { EXPECTED_CONFIRM_TOKEN, executeFailClosedRestore } from './dr_restore_guard.mjs';

const workRoot = fs.mkdtempSync('/tmp/ysm_phase_d4_');
const pgDataDir = path.join(workRoot, 'pgdata');
const pgPort = '15433';
let pgStarted = false;

const ageBin = resolveAgeBinary();
const ageKeygenBin = ageBin.endsWith('/age') ? ageBin.replace(/\/age$/, '/age-keygen') : 'age-keygen';

function run(cmd, args, opts = {}) {
  return execFileSync(cmd, args, { encoding: 'utf8', stdio: 'pipe', ...opts });
}

try {
  // -------------------------------------------------------------------------
  // 1. Secret redaction, path traversal, and symlink rejection tests
  // -------------------------------------------------------------------------
  const secretDb = 'postgresql://postgres:SuperSecretPass123@db.example.com:5432/postgres';
  const redacted = redactSecrets(
    `Failed connecting to ${secretDb} with Bearer tok_live_abc and AGE-SECRET-KEY-1ABCDEFGH`,
    ['my_smtp_app_password']
  );
  assert.doesNotMatch(redacted, /SuperSecretPass123/);
  assert.doesNotMatch(redacted, /tok_live_abc/);
  assert.doesNotMatch(redacted, /AGE-SECRET-KEY-1ABCDEFGH/);

  assert.throws(() => assertSafeRelativePath('../etc/passwd'), /SECURITY:/);
  assert.throws(() => assertSafeRelativePath('/abs/path.txt'), /SECURITY:/);
  assert.throws(() => assertSafeRelativePath('a/../../b'), /SECURITY:/);
  assert.throws(() => assertSafeRelativePath('a\\b.txt'), /SECURITY:/);

  const symBase = path.join(workRoot, 'sym_base');
  const outsideFile = path.join(workRoot, 'outside.txt');
  fs.mkdirSync(symBase, { recursive: true });
  fs.writeFileSync(outsideFile, 'outside');
  fs.symlinkSync(outsideFile, path.join(symBase, 'evil_link.txt'));
  assert.throws(() => resolveContainedPath(symBase, 'evil_link.txt'), /Symlink rejected/);
  console.log('TEST_SECURITY_PATH_SYMLINK_REDACTION: PASS');

  // -------------------------------------------------------------------------
  // 2. Encryption recipient validation & failure tests
  // -------------------------------------------------------------------------
  const keyFile = path.join(workRoot, 'age_id.txt');
  const wrongKeyFile = path.join(workRoot, 'age_wrong_id.txt');
  run(ageKeygenBin, ['-o', keyFile]);
  run(ageKeygenBin, ['-o', wrongKeyFile]);
  const keyContent = fs.readFileSync(keyFile, 'utf8');
  const pubKey = keyContent.match(/# public key: (age1\S+)/)[1];
  const privKey = keyContent
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.startsWith('AGE-SECRET-KEY-'));
  assert.ok(privKey, 'Must extract private age identity for negative test');

  assert.throws(() => validatePublicAgeRecipient(privKey), /Private age identity must NEVER/);
  assert.throws(() => validatePublicAgeRecipient('age1invalid'), /Invalid public age recipient/);
  assert.throws(
    () =>
      encryptFileWithAge({
        inputPath: path.join(workRoot, 'does_not_exist.bin'),
        outputPath: path.join(workRoot, 'out.age'),
        publicRecipient: pubKey,
      }),
    /does not exist/
  );
  console.log('TEST_ENCRYPTION_VALIDATION: PASS');

  // -------------------------------------------------------------------------
  // 3. Retry & GFS retention path tests
  // -------------------------------------------------------------------------
  let attempts = 0;
  const retryRes = await withRetry(
    async () => {
      attempts++;
      if (attempts < 3) throw new Error('Transient network error');
      return 'ok';
    },
    { maxAttempts: 3, baseDelayMs: 10, timeoutMs: 2000, label: 'retry-test' }
  );
  assert.equal(retryRes, 'ok');
  assert.equal(attempts, 3);

  assert.equal(classifyGfsTier(new Date('2026-12-01T00:00:00Z')), 'monthly');
  assert.equal(classifyGfsTier(new Date('2026-12-27T00:00:00Z')), 'weekly');
  assert.equal(classifyGfsTier(new Date('2026-12-25T00:00:00Z')), 'daily');
  const gfs = buildGfsPaths({ runId: 'run1', dateUtc: new Date('2026-12-25T00:00:00Z') });
  assert.equal(gfs.dbDumpKey, 'daily/20261225/run1/ysm_db_run1.dump.age');
  assert.equal(buildDedupBlobKey('a'.repeat(64)), `dedup/blobs/aa/${'a'.repeat(64)}.age`);
  console.log('TEST_RETRY_AND_GFS_PATHS: PASS');

  // -------------------------------------------------------------------------
  // 4. Concurrent execution lock test
  // -------------------------------------------------------------------------
  const lockTestPath = path.join(workRoot, 'conc.lock');
  const lock1 = acquireRunLock(lockTestPath);
  assert.throws(() => acquireRunLock(lockTestPath), /CONCURRENCY:/);
  releaseRunLock(lock1);
  console.log('TEST_CONCURRENT_RUN_LOCK: PASS');

  // -------------------------------------------------------------------------
  // 5. Start disposable local PostgreSQL cluster & run full runner
  // -------------------------------------------------------------------------
  run('initdb', ['-D', pgDataDir, '-A', 'trust', '--encoding=UTF8', '--locale=C']);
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
  pgStarted = true;

  const sourceUrl = `postgresql://localhost:${pgPort}/ysm_d4_source`;
  const restoreUrl = `postgresql://localhost:${pgPort}/ysm_dr_restore_test`;
  run('createdb', ['-h', '127.0.0.1', '-p', pgPort, 'ysm_d4_source']);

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
  run('psql', [
    sourceUrl,
    '-v',
    'ON_ERROR_STOP=1',
    '-c',
    `CREATE TABLE public.lesson_resources (id VARCHAR(64) PRIMARY KEY, storage_path TEXT NOT NULL);
     INSERT INTO public.lesson_resources VALUES ('r1', 'courses/c1/m1/notes.pdf');`,
  ]);

  const mockFiles = {
    'learning-resources': {
      'courses/c1/m1/notes.pdf': Buffer.from('PDF-M1'),
      'courses/c1/m2/notes.pdf': Buffer.from('PDF-M2-DUPLICATE'),
    },
    'placement-assets': {
      'candidates/2026/a.jpg': Buffer.from('JPG-SYNTH'),
    },
  };

  function makeMockStorageClient({ failDownload = false, partialDownload = false } = {}) {
    return {
      async listPage({ bucket, prefix, offset }) {
        if (offset > 0) return [];
        if (bucket === 'learning-resources' && prefix === '') {
          return [{ name: 'courses', id: null }, { name: 'empty-dir', id: null }];
        }
        if (bucket === 'learning-resources' && prefix === 'empty-dir') {
          return [];
        }
        if (bucket === 'learning-resources' && prefix === 'courses') {
          return [{ name: 'c1', id: null }];
        }
        if (bucket === 'learning-resources' && prefix === 'courses/c1') {
          return [{ name: 'm1', id: null }, { name: 'm2', id: null }];
        }
        if (bucket === 'learning-resources' && prefix === 'courses/c1/m1') {
          return [
            {
              name: 'notes.pdf',
              id: 'obj1',
              metadata: { size: mockFiles['learning-resources']['courses/c1/m1/notes.pdf'].length, mimetype: 'application/pdf' },
            },
          ];
        }
        if (bucket === 'learning-resources' && prefix === 'courses/c1/m2') {
          return [
            {
              name: 'notes.pdf',
              id: 'obj2',
              metadata: { size: mockFiles['learning-resources']['courses/c1/m2/notes.pdf'].length, mimetype: 'application/pdf' },
            },
          ];
        }
        if (bucket === 'placement-assets' && prefix === '') {
          return [{ name: 'candidates', id: null }];
        }
        if (bucket === 'placement-assets' && prefix === 'candidates') {
          return [{ name: '2026', id: null }];
        }
        if (bucket === 'placement-assets' && prefix === 'candidates/2026') {
          return [
            {
              name: 'a.jpg',
              id: 'obj3',
              metadata: { size: mockFiles['placement-assets']['candidates/2026/a.jpg'].length, mimetype: 'image/jpeg' },
            },
          ];
        }
        return [];
      },
      async downloadObject({ bucket, objectPath }) {
        if (failDownload) throw new Error('Simulated Storage download interruption');
        const buf = mockFiles[bucket][objectPath];
        if (partialDownload) return buf.subarray(0, 2);
        return buf;
      },
    };
  }

  const sentNotifications = [];
  const mockNotify = async (params) => {
    const res = await sendBackupNotification({
      ...params,
      smtpConfig: {
        host: 'smtp.gmail.com',
        port: 587,
        secure: false,
        user: 'admin@example.test',
        pass: 'fake_pass',
        from: 'admin@example.test',
        to: 'admin@example.test',
      },
      transportFactory: () => ({
        async sendMail(msg) {
          sentNotifications.push(msg);
          return { messageId: 'mock-id-1' };
        },
      }),
    });
    return res;
  };

  const backupRootDir = path.join(workRoot, 'backups');
  const summary = await executeBackupRun({
    runId: 'd4_ok_1',
    backupRootDir,
    directDatabaseUrl: sourceUrl,
    storageClient: makeMockStorageClient(),
    publicAgeRecipient: pubKey,
    dbReferencesProvider: async () => ({
      dbReferences: [{ bucket: 'learning-resources', path: 'courses/c1/m1/notes.pdf' }],
      pendingCleanupPaths: [],
    }),
    notifyFn: mockNotify,
  });

  assert.equal(summary.status, 'SUCCESS');
  assert.equal(summary.storage.objectCount, 3);
  assert.ok(fs.existsSync(summary.encryptedArtifacts.dbDump.path));
  assert.ok(fs.existsSync(path.join(backupRootDir, 'archives/d4_ok_1/COMPLETE.json')));
  const heartbeatPath = path.join(backupRootDir, 'health/last_success.json');
  const savedHeartbeat = fs.readFileSync(heartbeatPath, 'utf8');
  assert.ok(savedHeartbeat.includes('d4_ok_1'));

  // Decrypt & restore using fail-closed wrapper to prove end-to-end recoverability
  const decDump = path.join(workRoot, 'restored_d4.dump');
  run(ageBin, ['-d', '-i', keyFile, '-o', decDump, summary.encryptedArtifacts.dbDump.path]);
  executeFailClosedRestore({
    restoreDatabaseUrl: restoreUrl,
    confirmToken: EXPECTED_CONFIRM_TOKEN,
    dumpFilePath: decDump,
    stubsSqlPath,
    allowedPorts: new Set(['5432', '5433', '15433']),
  });
  const count = run('psql', [restoreUrl, '-t', '-A', '-c', 'SELECT COUNT(*) FROM public.lesson_resources;']).trim();
  assert.equal(count, '1');
  console.log('TEST_FULL_BACKUP_AND_RESTORE_RUNNER: PASS');

  // -------------------------------------------------------------------------
  // 6. Failure modes: partial download, interrupted download, checksum mismatch
  // -------------------------------------------------------------------------
  await assert.rejects(
    () =>
      executeBackupRun({
        runId: 'd4_fail_partial',
        backupRootDir,
        directDatabaseUrl: sourceUrl,
        storageClient: makeMockStorageClient({ partialDownload: true }),
        publicAgeRecipient: pubKey,
        notifyFn: mockNotify,
      }),
    /STORAGE_PARTIAL_DOWNLOAD/
  );
  assert.equal(fs.readFileSync(heartbeatPath, 'utf8'), savedHeartbeat, 'Heartbeat unchanged on partial download');

  await assert.rejects(
    () =>
      executeBackupRun({
        runId: 'd4_fail_download',
        backupRootDir,
        directDatabaseUrl: sourceUrl,
        storageClient: makeMockStorageClient({ failDownload: true }),
        publicAgeRecipient: pubKey,
        notifyFn: mockNotify,
      }),
    /Simulated Storage download interruption/
  );
  assert.equal(fs.readFileSync(heartbeatPath, 'utf8'), savedHeartbeat, 'Heartbeat unchanged on download failure');

  // Checksum mismatch detection
  const chkDir = path.join(workRoot, 'chk_stage');
  fs.mkdirSync(chkDir, { recursive: true });
  fs.writeFileSync(path.join(chkDir, 'file.bin'), 'tampered');
  assert.throws(
    () =>
      verifyStorageManifestFiles(
        [{ relativePath: 'file.bin', size: 8, sha256: '0'.repeat(64) }],
        chkDir
      ),
    /SHA-256 mismatch/
  );
  console.log('TEST_FAILURE_MODES_AND_HEARTBEAT_PROTECTION: PASS');
  assert.ok(sentNotifications.some((n) => n.subject.includes('FAILURE ALERT')));
  console.log('PHASE_D4_BACKUP_RUNNER_TESTS: ALL PASSED');
} finally {
  if (pgStarted) {
    try {
      run('pg_ctl', ['-D', pgDataDir, 'stop', '-m', 'immediate']);
    } catch {}
  }
  fs.rmSync(workRoot, { recursive: true, force: true });
}
