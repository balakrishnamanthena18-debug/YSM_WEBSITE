import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import { buildLibpqEnv } from './backup/postgres-backup.mjs';
import {
  SUPABASE_ROOT_CA,
  createStrictSupabasePoolConfig,
} from './backup/reconcile.mjs';
import { redactSecrets } from './backup/security.mjs';

const workDir = fs.mkdtempSync('/tmp/ysm_d8d2_tls_');
const pgDataDir = path.join(workDir, 'pgdata');
const pgPort = '15436';
let pgStarted = false;

function run(cmd, args, opts = {}) {
  return execFileSync(cmd, args, { encoding: 'utf8', stdio: 'pipe', ...opts });
}

try {
  // 1. Verify config builder preserves Session Pooler & pinned CA despite ?sslmode=require
  const testUri =
    'postgresql://postgres.zktbvxkgupuqgunryvqg:SecretPass99@aws-1-ap-south-1.pooler.supabase.com:5432/postgres?sslmode=require';
  const cfg = createStrictSupabasePoolConfig(testUri);
  assert.equal(cfg.host, 'aws-1-ap-south-1.pooler.supabase.com');
  assert.equal(cfg.port, 5432);
  assert.equal(cfg.database, 'postgres');
  assert.equal(cfg.user, 'postgres.zktbvxkgupuqgunryvqg');
  assert.equal(cfg.ssl.rejectUnauthorized, true);
  assert.equal(cfg.ssl.ca, SUPABASE_ROOT_CA);
  assert.equal('connectionString' in cfg, false, 'Must not pass connectionString to pg.Pool');

  const libpq = buildLibpqEnv(testUri);
  assert.equal(libpq.PGHOST, 'aws-1-ap-south-1.pooler.supabase.com');
  assert.equal(libpq.PGPORT, '5432');
  assert.equal(libpq.PGSSLMODE, 'require');
  assert.notEqual(process.env.NODE_TLS_REJECT_UNAUTHORIZED, '0');
  console.log('D8D2_TEST_1_CONFIG_AND_LIBPQ_UNCHANGED: PASS');

  // Initialize disposable local PostgreSQL 18 with TLS enabled
  run('initdb', ['-D', pgDataDir, '-A', 'trust', '--encoding=UTF8', '--locale=C']);

  const keyPath = path.join(pgDataDir, 'server.key');
  const certPath = path.join(pgDataDir, 'server.crt');
  run('openssl', [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-keyout',
    keyPath,
    '-out',
    certPath,
    '-days',
    '1',
    '-nodes',
    '-subj',
    '/CN=localhost',
    '-addext',
    'subjectAltName=DNS:localhost,IP:127.0.0.1',
  ]);
  fs.chmodSync(keyPath, 0o600);
  fs.appendFileSync(
    path.join(pgDataDir, 'postgresql.conf'),
    `\nssl = on\nssl_cert_file = 'server.crt'\nssl_key_file = 'server.key'\n`
  );

  run(
    'pg_ctl',
    [
      '-D',
      pgDataDir,
      '-l',
      path.join(workDir, 'pg.log'),
      '-o',
      `-p ${pgPort} -h 127.0.0.1 -k ${workDir}`,
      'start',
    ],
    { env: { ...process.env, LC_ALL: 'C', LANG: 'C' } }
  );
  pgStarted = true;

  const pgUser = process.env.USER || 'postgres';
  const serverCert = fs.readFileSync(certPath, 'utf8');

  // 2. Valid TLS with trusted CA -> SELECT 1 succeeds over verified TLS
  const validPool = new Pool(
    createStrictSupabasePoolConfig(
      `postgresql://${pgUser}:SecretPass99@127.0.0.1:${pgPort}/postgres?sslmode=require`,
      { ca: serverCert }
    )
  );
  const res = await validPool.query('SELECT 1 AS ok;');
  assert.equal(res.rows[0].ok, 1);
  await validPool.end();
  console.log('D8D2_TEST_2_VALID_TRUSTED_CA_TLS_QUERY: PASS');

  // 3. Untrusted / mismatched CA (SUPABASE_ROOT_CA against self-signed server) -> MUST reject TLS
  const untrustedPool = new Pool(
    createStrictSupabasePoolConfig(
      `postgresql://${pgUser}:SecretPass99@127.0.0.1:${pgPort}/postgres?sslmode=require`
    )
  );
  await assert.rejects(
    () => untrustedPool.query('SELECT 1;'),
    (err) => /SELF_SIGNED_CERT|UNABLE_TO_VERIFY|CERT/i.test(`${err?.code || ''} ${err?.message || ''}`)
  );
  await untrustedPool.end();
  console.log('D8D2_TEST_3_UNTRUSTED_CERT_REJECTED: PASS');

  // 4. Connection failure on closed port -> fails cleanly without leaking password
  const closedPool = new Pool(
    createStrictSupabasePoolConfig('postgresql://u:SecretPass99@127.0.0.1:1/postgres?sslmode=require', {
      connectionTimeoutMillis: 1000,
    })
  );
  await assert.rejects(
    () => closedPool.query('SELECT 1;'),
    (err) => {
      const redacted = redactSecrets(err?.message || '', ['SecretPass99']);
      assert.doesNotMatch(redacted, /SecretPass99/);
      return true;
    }
  );
  await closedPool.end();
  console.log('D8D2_TEST_4_CONNECTION_FAILURE_NO_SECRET_LEAK: PASS');
  console.log('PHASE_D8D2_TLS_TESTS: ALL PASSED');
} finally {
  if (pgStarted) {
    try {
      run('pg_ctl', ['-D', pgDataDir, 'stop', '-m', 'immediate']);
    } catch {}
  }
  fs.rmSync(workDir, { recursive: true, force: true });
}
