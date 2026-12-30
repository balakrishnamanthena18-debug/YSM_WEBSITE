import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveAgeBinary } from './backup/encryption.mjs';
import { verifyEncryptedArtifacts } from './backup/integrity.mjs';
import { buildLibpqEnv } from './backup/postgres-backup.mjs';
import { withRetry } from './backup/retry.mjs';
import { cleanupAbandonedStaging, executeBackupRun } from './backup/runner.mjs';
import {
  acquireRunLock,
  releaseRunLock,
  validateRunId,
} from './backup/security.mjs';
import { exportStorageBuckets } from './backup/storage-export.mjs';
import { listBucketObjectsRecursive } from './backup/storage-traversal.mjs';

const workRoot = fs.mkdtempSync('/tmp/ysm_phase_d6_');
const pgDataDir = path.join(workRoot, 'pgdata');
const pgPort = '15435';
let pgStarted = false;

const ageBin = resolveAgeBinary();
const ageKeygenBin = ageBin.endsWith('/age') ? ageBin.replace(/\/age$/, '/age-keygen') : 'age-keygen';

function run(cmd, args, opts = {}) {
  return execFileSync(cmd, args, { encoding: 'utf8', stdio: 'pipe', ...opts });
}

try {
  const keyFile = path.join(workRoot, 'age_id.txt');
  run(ageKeygenBin, ['-o', keyFile]);
  const pubKey = fs.readFileSync(keyFile, 'utf8').match(/# public key: (age1\S+)/)[1];

  // 13. Invalid runId path traversal attempts
  for (const badId of ['', '../evil', 'a/b', 'a\\b', 'x'.repeat(81), 'bad id']) {
    assert.throws(() => validateRunId(badId), /SECURITY:/);
  }
  assert.equal(validateRunId('ysm_20261225-01'), 'ysm_20261225-01');
  console.log('D6_TEST_13_RUNID_VALIDATION: PASS');

  // 12. DB credentials absent from process arguments (libpq env vars only)
  const libpqEnv = buildLibpqEnv('postgresql://backup_user:TopSecretPass!@db.example.local:5432/appdb?sslmode=require');
  assert.equal(libpqEnv.PGPASSWORD, 'TopSecretPass!');
  assert.equal(libpqEnv.PGUSER, 'backup_user');
  assert.equal(libpqEnv.PGHOST, 'db.example.local');
  assert.equal(libpqEnv.PGSSLMODE, 'require');
  console.log('D6_TEST_12_LIBPQ_ENV_NO_CLI_CREDS: PASS');

  // 3, 4, 5. Stale-lock recovery, PID reuse / ownership mismatch, concurrent acquisition
  const lockPath = path.join(workRoot, '.backup.lock');
  // 3a: Dead PID stale lock recovered automatically
  fs.writeFileSync(
    lockPath,
    JSON.stringify({
      pid: 999999,
      hostname: os.hostname(),
      processStartIdentity: 'dead-proc',
      createdAt: new Date().toISOString(),
      ownerToken: 'dead-token',
    })
  );
  const lockRecovered = acquireRunLock(lockPath, { pidAliveFn: () => false });
  assert.ok(lockRecovered.ownerToken);

  // 5: Concurrent acquisition rejected while lock is active
  assert.throws(() => acquireRunLock(lockPath, { pidAliveFn: () => true }), /CONCURRENCY:/);

  // 4a: Ownership mismatch refuses to unlink another process's lock
  const foreignHandle = { fd: -1, lockFilePath: lockPath, ownerToken: 'wrong-token', pid: process.pid };
  assert.equal(releaseRunLock(foreignHandle), false);
  assert.equal(fs.existsSync(lockPath), true);
  assert.equal(releaseRunLock(lockRecovered), true);

  // 4b: PID reuse (same PID + host, different processStartIdentity) treated as stale
  fs.writeFileSync(
    lockPath,
    JSON.stringify({
      pid: process.pid,
      hostname: os.hostname(),
      processStartIdentity: 'old-process-instance',
      createdAt: new Date().toISOString(),
      ownerToken: 'old-token',
    })
  );
  const lockAfterPidReuse = acquireRunLock(lockPath, {
    processStartIdentity: 'new-process-instance',
    pidAliveFn: () => true,
  });
  assert.equal(releaseRunLock(lockAfterPidReuse), true);
  console.log('D6_TEST_3_4_5_LOCKS_AND_PID_REUSE: PASS');

  // 6 & 7. Multi-page Storage traversal & duplicate object deduplication
  let pageCalls = 0;
  const multiPageClient = async ({ prefix, offset }) => {
    pageCalls++;
    if (prefix === '' && offset === 0) {
      return [
        { name: 'a.pdf', id: '1', metadata: { size: 3 } },
        { name: 'b.pdf', id: '2', metadata: { size: 3 } },
      ];
    }
    if (prefix === '' && offset === 2) {
      // Simulate concurrent alphabetical shift returning b.pdf again + c.pdf
      return [
        { name: 'b.pdf', id: '2', metadata: { size: 3 } },
        { name: 'c.pdf', id: '3', metadata: { size: 3 } },
      ];
    }
    return [];
  };
  const traversed = await listBucketObjectsRecursive(multiPageClient, 'learning-resources', { pageSize: 2 });
  assert.equal(pageCalls, 3);
  assert.equal(traversed.uniqueListedCount, 3);
  assert.deepEqual(
    traversed.objects.map((o) => o.path),
    ['a.pdf', 'b.pdf', 'c.pdf']
  );
  console.log('D6_TEST_6_7_MULTIPAGE_AND_DEDUP: PASS');

  // 8. Missing / null object size rejected
  const nullSizeClient = {
    async listPage({ offset }) {
      if (offset > 0) return [];
      return [{ name: 'bad.bin', id: '1', metadata: {} }];
    },
    async downloadObject() {
      return Buffer.from('abc');
    },
  };
  await assert.rejects(
    () =>
      exportStorageBuckets({
        buckets: ['learning-resources'],
        client: nullSizeClient,
        stagingDir: path.join(workRoot, 'null_size_stage'),
        outputDir: path.join(workRoot, 'null_size_out'),
        runId: 'd6_null_size',
      }),
    /STORAGE_INVALID_SIZE/
  );
  console.log('D6_TEST_8_NULL_SIZE_REJECTED: PASS');

  // 9. 4xx vs 5xx retry behavior
  let count404 = 0;
  await assert.rejects(
    () =>
      withRetry(
        async () => {
          count404++;
          const err = new Error('Not found');
          err.status = 404;
          throw err;
        },
        { maxAttempts: 3, baseDelayMs: 5 }
      ),
    /Not found/
  );
  assert.equal(count404, 1, 'HTTP 404 must NOT be retried');

  let count503 = 0;
  const res503 = await withRetry(
    async () => {
      count503++;
      if (count503 < 3) {
        const err = new Error('Service unavailable');
        err.status = 503;
        err.retryAfterMs = 5;
        throw err;
      }
      return 'recovered';
    },
    { maxAttempts: 3, baseDelayMs: 5 }
  );
  assert.equal(res503, 'recovered');
  assert.equal(count503, 3, 'HTTP 503 must be retried up to maxAttempts');
  console.log('D6_TEST_9_RETRY_CLASSIFICATION: PASS');

  // Start disposable local PostgreSQL cluster for end-to-end runner tests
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

  const sourceUrl = `postgresql://localhost:${pgPort}/ysm_d6_source`;
  run('createdb', ['-h', '127.0.0.1', '-p', pgPort, 'ysm_d6_source']);
  run('psql', [sourceUrl, '-v', 'ON_ERROR_STOP=1', '-c', 'CREATE TABLE public.t1 (id INT PRIMARY KEY); INSERT INTO public.t1 VALUES (1);']);

  const backupRootDir = path.join(workRoot, 'backups');
  const mockNotify = async () => ({ sent: false, configured: false });
  const okClient = {
    async listPage({ bucket, offset }) {
      if (offset > 0) return [];
      return bucket === 'learning-resources'
        ? [{ name: 'doc.pdf', id: '1', metadata: { size: 4 } }]
        : [];
    },
    async downloadObject() {
      return Buffer.from('DATA');
    },
  };

  // Abandoned staging recovery check (dead PID dir removed, active PID dir preserved)
  const stagingRoot = path.join(backupRootDir, 'staging');
  const deadStage = path.join(stagingRoot, 'abandoned_dead');
  const activeStage = path.join(stagingRoot, 'active_other');
  fs.mkdirSync(deadStage, { recursive: true });
  fs.mkdirSync(activeStage, { recursive: true });
  fs.writeFileSync(
    path.join(deadStage, '.staging_owner.json'),
    JSON.stringify({ pid: 999999, hostname: os.hostname(), startedAt: new Date().toISOString() })
  );
  fs.writeFileSync(
    path.join(activeStage, '.staging_owner.json'),
    JSON.stringify({ pid: process.pid, hostname: os.hostname(), startedAt: new Date().toISOString() })
  );
  const cleanedDirs = cleanupAbandonedStaging(stagingRoot);
  assert.deepEqual(cleanedDirs, ['abandoned_dead']);
  assert.equal(fs.existsSync(activeStage), true);
  fs.rmSync(activeStage, { recursive: true, force: true });

  // 10. Successful run -> ciphertext SHA-256 verification
  const okSummary = await executeBackupRun({
    runId: 'd6_ok',
    backupRootDir,
    directDatabaseUrl: sourceUrl,
    storageClient: okClient,
    publicAgeRecipient: pubKey,
    notifyFn: mockNotify,
    registerSignalHandlers: false,
  });
  verifyEncryptedArtifacts(okSummary.encryptedArtifacts);
  const completeJson = JSON.parse(fs.readFileSync(path.join(backupRootDir, 'archives/d6_ok/COMPLETE.json'), 'utf8'));
  const heartbeatJson = JSON.parse(fs.readFileSync(path.join(backupRootDir, 'health/last_success.json'), 'utf8'));
  assert.equal(completeJson.encryptedArtifacts.dbDump.sha256, okSummary.encryptedArtifacts.dbDump.sha256);
  assert.equal(heartbeatJson.encryptedArtifacts.dbDump.sha256, okSummary.encryptedArtifacts.dbDump.sha256);
  assert.equal(fs.existsSync(path.join(stagingRoot, 'd6_ok')), false, 'Plaintext staging must be cleaned on success');
  console.log('D6_TEST_10_CIPHERTEXT_SHA256: PASS');

  // 11. Corrupted encrypted artifact detected before decryption
  const corruptedArtifacts = structuredClone(okSummary.encryptedArtifacts);
  const dumpBytes = fs.readFileSync(corruptedArtifacts.dbDump.path);
  dumpBytes[dumpBytes.length - 5] ^= 0xff;
  fs.writeFileSync(corruptedArtifacts.dbDump.path, dumpBytes);
  assert.throws(() => verifyEncryptedArtifacts(corruptedArtifacts), /Ciphertext SHA-256 mismatch/);
  console.log('D6_TEST_11_CORRUPTED_ARTIFACT_DETECTED: PASS');

  // 1, 14, 15. Plaintext cleanup after normal failure + no COMPLETE.json + heartbeat preserved
  const savedHeartbeatBeforeFail = fs.readFileSync(path.join(backupRootDir, 'health/last_success.json'), 'utf8');
  await assert.rejects(
    () =>
      executeBackupRun({
        runId: 'd6_fail',
        backupRootDir,
        directDatabaseUrl: sourceUrl,
        storageClient: okClient,
        publicAgeRecipient: pubKey,
        dbReferencesProvider: async () => ({
          dbReferences: [{ bucket: 'learning-resources', path: 'missing_object.pdf' }],
          pendingCleanupPaths: [],
        }),
        notifyFn: mockNotify,
        registerSignalHandlers: false,
      }),
    /RECONCILIATION_FAILED/
  );
  assert.equal(fs.existsSync(path.join(stagingRoot, 'd6_fail')), false, 'Plaintext staging must be cleaned on failure');
  assert.equal(fs.existsSync(path.join(backupRootDir, 'archives/d6_fail/COMPLETE.json')), false, 'COMPLETE.json must not exist on failure');
  assert.equal(fs.readFileSync(path.join(backupRootDir, 'health/last_success.json'), 'utf8'), savedHeartbeatBeforeFail);
  console.log('D6_TEST_1_14_15_FAILURE_CLEANUP_AND_HEARTBEAT: PASS');

  // 2. SIGTERM & SIGINT handling cleans up staging & lock
  for (const sig of ['SIGTERM', 'SIGINT']) {
    const sigRunId = `d6_${sig.toLowerCase()}`;
    const childScript = `
      import { executeBackupRun } from './scripts/backup/runner.mjs';
      await executeBackupRun({
        runId: '${sigRunId}',
        backupRootDir: ${JSON.stringify(backupRootDir)},
        directDatabaseUrl: ${JSON.stringify(sourceUrl)},
        storageClient: {
          async listPage() {
            console.log('READY_FOR_SIGNAL');
            await new Promise((r) => setTimeout(r, 30000));
            return [];
          },
          async downloadObject() { return Buffer.alloc(0); }
        },
        publicAgeRecipient: ${JSON.stringify(pubKey)},
        notifyFn: async () => ({ sent: false }),
      });
    `;
    const child = spawn(process.execPath, ['--input-type=module', '-e', childScript], {
      cwd: process.cwd(),
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error(`Timeout waiting for ${sig} child`)), 10_000);
      child.stdout.on('data', (chunk) => {
        if (String(chunk).includes('READY_FOR_SIGNAL')) {
          clearTimeout(timeout);
          child.kill(sig);
          resolve();
        }
      });
    });

    const exitCode = await new Promise((resolve) => child.on('exit', (code) => resolve(code)));
    assert.equal(exitCode, sig === 'SIGINT' ? 130 : 143);
    assert.equal(fs.existsSync(path.join(stagingRoot, sigRunId)), false, `Staging must be cleaned on ${sig}`);
    assert.equal(fs.existsSync(path.join(backupRootDir, '.backup.lock')), false, `Lock must be released on ${sig}`);
  }
  console.log('D6_TEST_2_SIGINT_SIGTERM_CLEANUP: PASS');
  console.log('PHASE_D6_REMEDIATION_TESTS: ALL 15 ADVERSARIAL TESTS PASSED');
} finally {
  if (pgStarted) {
    try {
      run('pg_ctl', ['-D', pgDataDir, 'stop', '-m', 'immediate']);
    } catch {}
  }
  fs.rmSync(workRoot, { recursive: true, force: true });
}
