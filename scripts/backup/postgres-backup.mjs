import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { sha256File } from './integrity.mjs';
import { ensureSecureDir, validateRunId } from './security.mjs';

/**
 * Parses a PostgreSQL connection URI into minimal libpq environment variables
 * so credentials are NEVER passed on the `pg_dump` / `pg_restore` CLI argv.
 */
export function buildLibpqEnv(directDatabaseUrl) {
  if (!directDatabaseUrl) {
    throw new Error('POSTGRES_BACKUP: directDatabaseUrl is required.');
  }
  const parsed = new URL(directDatabaseUrl);
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error('POSTGRES_BACKUP: Invalid PostgreSQL URI protocol.');
  }

  const env = {
    PATH: process.env.PATH || '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin',
    HOME: process.env.HOME || '/tmp',
    LC_ALL: 'C',
    LANG: 'C',
    PGHOST: parsed.hostname,
    PGPORT: parsed.port || '5432',
    PGDATABASE: parsed.pathname.replace(/^\//, '') || 'postgres',
  };

  if (parsed.username) {
    env.PGUSER = decodeURIComponent(parsed.username);
  }
  if (parsed.password) {
    env.PGPASSWORD = decodeURIComponent(parsed.password);
  }
  const sslMode = parsed.searchParams.get('sslmode');
  if (sslMode) {
    env.PGSSLMODE = sslMode;
  }
  return env;
}

/**
 * Exports the PostgreSQL `--schema=public` application database in custom format + plain SQL DDL,
 * verifies the archive table of contents via `pg_restore --list`, and records SHA-256 checksums.
 */
export function runPostgresBackup({
  directDatabaseUrl,
  outputDir,
  runId,
  timeoutMs = 120_000,
}) {
  validateRunId(runId);
  const libpqEnv = buildLibpqEnv(directDatabaseUrl);

  ensureSecureDir(outputDir);
  const dumpFileName = `ysm_db_${runId}.dump`;
  const schemaFileName = `ysm_schema_${runId}.sql`;
  const tocFileName = `ysm_toc_${runId}.txt`;

  const dumpPath = path.join(outputDir, dumpFileName);
  const schemaPath = path.join(outputDir, schemaFileName);
  const tocPath = path.join(outputDir, tocFileName);

  const runChild = (cmd, args) => {
    const res = spawnSync(cmd, args, {
      stdio: 'pipe',
      encoding: 'utf8',
      timeout: timeoutMs,
      env: libpqEnv,
    });
    if (res.error) throw res.error;
    if (res.status !== 0) {
      throw new Error(`POSTGRES_BACKUP: ${cmd} exited with status ${res.status}: ${res.stderr || ''}`);
    }
    return res.stdout || '';
  };

  runChild('pg_dump', [
    '--schema=public',
    '--format=custom',
    '--compress=9',
    '--no-owner',
    '--no-privileges',
    '--file',
    dumpPath,
  ]);

  runChild('pg_dump', [
    '--schema=public',
    '--schema-only',
    '--no-owner',
    '--no-privileges',
    '--file',
    schemaPath,
  ]);

  const toc = runChild('pg_restore', ['--list', dumpPath]);
  fs.writeFileSync(tocPath, toc, { mode: 0o600 });

  const dumpStat = fs.statSync(dumpPath);
  if (dumpStat.size === 0) {
    throw new Error('POSTGRES_BACKUP: pg_dump produced an empty archive.');
  }

  return {
    dumpFileName,
    schemaFileName,
    tocFileName,
    dumpPath,
    schemaPath,
    tocPath,
    dumpBytes: dumpStat.size,
    dumpSha256: sha256File(dumpPath),
    schemaSha256: sha256File(schemaPath),
  };
}
