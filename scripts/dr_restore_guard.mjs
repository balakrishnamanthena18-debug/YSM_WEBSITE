#!/usr/bin/env node
/**
 * Fail-Closed Isolated PostgreSQL Restore Wrapper
 * Validates the actual RESTORE_DATABASE_URL and confirmation token, then
 * executes dropdb + createdb + local_supabase_stubs.sql + pg_restore in one atomic flow.
 * Never relies on a separately executed validation command or standalone TARGET_HOST variable.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

export const EXPECTED_CONFIRM_TOKEN = 'DROP-AND-RESTORE-YSM-DR-TEST';
const ALLOWED_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const DEFAULT_ALLOWED_PORTS = new Set(['5432', '5433']);
const ALLOWED_DB_NAME = 'ysm_dr_restore_test';

export function validateRestoreTarget(
  restoreDatabaseUrl,
  confirmToken,
  { allowedPorts = DEFAULT_ALLOWED_PORTS } = {}
) {
  if (confirmToken !== EXPECTED_CONFIRM_TOKEN) {
    throw new Error('ABORT: Missing or invalid RESTORE_CONFIRM_TOKEN.');
  }
  if (!restoreDatabaseUrl || typeof restoreDatabaseUrl !== 'string') {
    throw new Error('ABORT: RESTORE_DATABASE_URL is required.');
  }

  let parsed;
  try {
    parsed = new URL(restoreDatabaseUrl);
  } catch {
    throw new Error('ABORT: Invalid RESTORE_DATABASE_URL syntax.');
  }

  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error(`ABORT: Invalid protocol "${parsed.protocol}".`);
  }

  const host = parsed.hostname.toLowerCase();
  if (!host || !ALLOWED_HOSTS.has(host) || host.includes('supabase')) {
    throw new Error(`ABORT: Non-loopback or Supabase hostname rejected: "${parsed.hostname}".`);
  }

  const port = parsed.port || '5432';
  if (!allowedPorts.has(port)) {
    throw new Error(`ABORT: Unexpected port rejected: "${port}".`);
  }

  const dbName = parsed.pathname.replace(/^\//, '');
  if (dbName !== ALLOWED_DB_NAME) {
    throw new Error(`ABORT: Target database must be "${ALLOWED_DB_NAME}", got "${dbName}".`);
  }

  return { parsed, host, port, dbName };
}

export function executeFailClosedRestore({
  restoreDatabaseUrl,
  confirmToken,
  dumpFilePath,
  stubsSqlPath,
  allowedPorts = DEFAULT_ALLOWED_PORTS,
}) {
  const { host, port, dbName } = validateRestoreTarget(restoreDatabaseUrl, confirmToken, {
    allowedPorts,
  });
  if (!fs.existsSync(dumpFilePath)) {
    throw new Error(`ABORT: Dump file not found: ${dumpFilePath}`);
  }
  if (!fs.existsSync(stubsSqlPath)) {
    throw new Error(`ABORT: Stubs SQL file not found: ${stubsSqlPath}`);
  }

  const cleanHost = host.replace(/^\[|\]$/g, '');

  execFileSync('dropdb', ['--if-exists', '-h', cleanHost, '-p', port, dbName], {
    stdio: 'pipe',
  });
  execFileSync('createdb', ['-h', cleanHost, '-p', port, dbName], {
    stdio: 'pipe',
  });
  execFileSync('psql', [restoreDatabaseUrl, '-v', 'ON_ERROR_STOP=1', '-f', stubsSqlPath], {
    stdio: 'pipe',
  });
  execFileSync(
    'pg_restore',
    [
      '--dbname',
      restoreDatabaseUrl,
      '--schema=public',
      '--no-owner',
      '--no-privileges',
      '--exit-on-error',
      dumpFilePath,
    ],
    { stdio: 'pipe' }
  );

  return { host: cleanHost, port, dbName };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const restoreDatabaseUrl = process.env.RESTORE_DATABASE_URL || '';
  const confirmToken = process.env.RESTORE_CONFIRM_TOKEN || '';
  const dumpFilePath = process.argv[2] || '';
  const stubsSqlPath = process.argv[3] || '';

  try {
    const res = executeFailClosedRestore({
      restoreDatabaseUrl,
      confirmToken,
      dumpFilePath,
      stubsSqlPath,
    });
    console.log(`FAIL_CLOSED_RESTORE: PASS -> ${res.host}:${res.port}/${res.dbName}`);
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
