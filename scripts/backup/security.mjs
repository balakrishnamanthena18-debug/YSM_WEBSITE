import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PROCESS_START_IDENTITY = `${process.pid}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;

/**
 * Validates runId against strict allowlist to prevent path traversal or oversized names.
 */
export function validateRunId(runId) {
  if (typeof runId !== 'string' || runId.length === 0 || runId.length > 80) {
    throw new Error('SECURITY: runId must be a non-empty string (max 80 chars).');
  }
  if (!/^[A-Za-z0-9_-]+$/.test(runId)) {
    throw new Error(`SECURITY: Invalid runId "${runId}" (allowed: A-Z, a-z, 0-9, _, -).`);
  }
  return runId;
}

/**
 * Redacts credentials, URLs with userinfo, and known secret values from logs/diagnostics.
 */
export function redactSecrets(input, secretValues = []) {
  let out = String(input ?? '');
  out = out.replace(/([a-zA-Z][a-zA-Z0-9+.-]*:\/\/)([^:@\s]+):([^@\s]+)@/g, '$1[REDACTED]:[REDACTED]@');
  out = out.replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1[REDACTED]');
  out = out.replace(/AGE-SECRET-KEY-[A-Z0-9-]+/g, '[REDACTED_AGE_IDENTITY]');

  for (const secret of secretValues) {
    if (secret && typeof secret === 'string' && secret.length >= 4) {
      out = out.split(secret).join('[REDACTED]');
    }
  }
  return out;
}

/**
 * Validates a relative storage/archive path against traversal, null bytes, and absolute prefixes.
 */
export function assertSafeRelativePath(relPath) {
  if (typeof relPath !== 'string' || relPath.length === 0) {
    throw new Error('SECURITY: Empty relative path rejected.');
  }
  if (relPath.includes('\0') || relPath.includes('\\')) {
    throw new Error(`SECURITY: Illegal characters in path: "${relPath}"`);
  }
  if (path.isAbsolute(relPath) || relPath.startsWith('/')) {
    throw new Error(`SECURITY: Absolute path rejected: "${relPath}"`);
  }
  const segments = relPath.split('/');
  if (segments.some((s) => s === '' || s === '.' || s === '..')) {
    throw new Error(`SECURITY: Path traversal or empty segment rejected: "${relPath}"`);
  }
  return relPath;
}

/**
 * Safely resolves a relative path inside baseDir and rejects any symlink inside the hierarchy.
 */
export function resolveContainedPath(baseDir, relPath) {
  assertSafeRelativePath(relPath);
  const absBase = fs.realpathSync(baseDir);
  const target = path.resolve(absBase, relPath);
  const prefix = absBase.endsWith(path.sep) ? absBase : `${absBase}${path.sep}`;
  if (!target.startsWith(prefix)) {
    throw new Error(`SECURITY: Path escapes base directory: "${relPath}"`);
  }

  const parts = relPath.split('/');
  let cursor = absBase;
  for (let i = 0; i < parts.length; i++) {
    cursor = path.join(cursor, parts[i]);
    if (fs.existsSync(cursor)) {
      const stat = fs.lstatSync(cursor);
      if (stat.isSymbolicLink()) {
        throw new Error(`SECURITY: Symlink rejected in backup path: "${relPath}"`);
      }
    }
  }
  return target;
}

export function ensureSecureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true, mode: 0o700 });
  fs.chmodSync(dirPath, 0o700);
}

export function writeSecureFile(filePath, content) {
  fs.writeFileSync(filePath, content, { mode: 0o600 });
  fs.chmodSync(filePath, 0o600);
}

export function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    if (err && err.code === 'EPERM') return true;
    return false;
  }
}

function isLockStale(lockData, { staleTtlMs, processStartIdentity, pidAliveFn }) {
  if (!lockData || typeof lockData !== 'object') return true;
  const createdMs = Date.parse(lockData.createdAt || '');
  if (!Number.isFinite(createdMs) || Date.now() - createdMs > staleTtlMs) {
    return true;
  }
  if (lockData.hostname === os.hostname()) {
    if (!pidAliveFn(lockData.pid)) {
      return true;
    }
    // Detect PID reuse: if same PID and same host but different processStartIdentity
    if (lockData.pid === process.pid && lockData.processStartIdentity !== processStartIdentity) {
      return true;
    }
  }
  return false;
}

/**
 * Acquires an exclusive filesystem lock with cryptographic ownerToken, PID/host/start-identity
 * metadata, and race-safe stale-lock recovery.
 */
export function acquireRunLock(
  lockFilePath,
  {
    staleTtlMs = 2 * 60 * 60 * 1000,
    processStartIdentity = PROCESS_START_IDENTITY,
    pidAliveFn = isPidAlive,
  } = {}
) {
  ensureSecureDir(path.dirname(lockFilePath));
  const ownerToken = crypto.randomBytes(16).toString('hex');
  const lockPayload = {
    pid: process.pid,
    hostname: os.hostname(),
    processStartIdentity,
    createdAt: new Date().toISOString(),
    ownerToken,
  };

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = fs.openSync(lockFilePath, 'wx', 0o600);
      fs.writeFileSync(fd, JSON.stringify(lockPayload, null, 2));
      return { fd, lockFilePath, ownerToken, pid: process.pid };
    } catch (err) {
      if (!err || err.code !== 'EEXIST') throw err;

      // Inspect existing lock for staleness
      let rawExisting = '';
      let existingData = null;
      try {
        rawExisting = fs.readFileSync(lockFilePath, 'utf8');
        existingData = JSON.parse(rawExisting);
      } catch {
        // Corrupt/unparseable lock file treated as stale only on first attempt
      }

      if (attempt === 0 && isLockStale(existingData, { staleTtlMs, processStartIdentity, pidAliveFn })) {
        // Race-safe stale removal: re-verify raw contents immediately before unlinking
        try {
          const currentRaw = fs.readFileSync(lockFilePath, 'utf8');
          if (currentRaw === rawExisting) {
            fs.unlinkSync(lockFilePath);
            continue;
          }
        } catch {
          continue;
        }
      }

      throw new Error(`CONCURRENCY: Another backup run is already in progress (lock: ${lockFilePath}).`);
    }
  }

  throw new Error(`CONCURRENCY: Unable to acquire backup lock (${lockFilePath}).`);
}

/**
 * Releases the lock ONLY if the current lock file on disk still matches our ownerToken and pid.
 */
export function releaseRunLock(lockHandle) {
  if (!lockHandle) return false;
  try {
    fs.closeSync(lockHandle.fd);
  } catch {}

  try {
    if (!fs.existsSync(lockHandle.lockFilePath)) return false;
    const raw = fs.readFileSync(lockHandle.lockFilePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed.ownerToken === lockHandle.ownerToken && parsed.pid === lockHandle.pid) {
      fs.unlinkSync(lockHandle.lockFilePath);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}
