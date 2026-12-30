import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { sha256File } from './integrity.mjs';
import { assertSafeRelativePath, ensureSecureDir, redactSecrets, resolveContainedPath } from './security.mjs';

const BLOCKED_SUPABASE_PROJECT_REFS = [
  'zktbvxkgupuqgunryvqg', // Production
  'rzylqqunimaqvjbboncv', // Staging
];

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

const MIME_TYPE_RE = /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i;
const DEFAULT_MAX_ARCHIVE_ENTRIES = 10_000;
const DEFAULT_MAX_UNCOMPRESSED_BYTES = 512 * 1024 * 1024; // 512 MiB conservative default
const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;

/**
 * Validates that a Storage restore target URL is explicitly configured and refuses
 * production, staging, and non-loopback targets unless explicitly overridden.
 */
export function assertSafeRestoreTarget(targetUrl, { allowNonLocalTarget = false } = {}) {
  if (!targetUrl || typeof targetUrl !== 'string') {
    throw new Error('RESTORE_TARGET: Explicit targetUrl is required.');
  }
  const trimmed = targetUrl.trim();
  for (const ref of BLOCKED_SUPABASE_PROJECT_REFS) {
    if (trimmed.toLowerCase().includes(ref)) {
      throw new Error(`RESTORE_TARGET_BLOCKED: Refusing restore to protected project ref (${ref}).`);
    }
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('RESTORE_TARGET: Invalid targetUrl format.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('RESTORE_TARGET: Only http/https target URLs are permitted.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('RESTORE_TARGET: Credentials must not be embedded in targetUrl.');
  }
  if (!allowNonLocalTarget && !LOOPBACK_HOSTS.has(parsed.hostname)) {
    throw new Error(
      `RESTORE_TARGET_BLOCKED: Non-local host "${parsed.hostname}" rejected by default. Pass allowNonLocalTarget only after explicit owner approval.`
    );
  }
  return trimmed.replace(/\/+$/, '');
}

/**
 * Validates a MIME type strictly (M-02): rejects CR, LF, NUL, and malformed MIME strings.
 */
export function validateMimeType(rawMime) {
  if (typeof rawMime !== 'string') {
    throw new Error('RESTORE_INVALID_MIME: MIME type must be a non-empty string.');
  }
  if (/[\r\n\0]/.test(rawMime)) {
    throw new Error('RESTORE_INVALID_MIME: MIME type contains forbidden control characters.');
  }
  const trimmed = rawMime.trim();
  if (!trimmed || !MIME_TYPE_RE.test(trimmed)) {
    throw new Error(`RESTORE_INVALID_MIME: Invalid MIME type format "${trimmed}".`);
  }
  return trimmed;
}

/**
 * Validates manifest object records and rejects duplicates, unsafe paths, or invalid metadata.
 */
export function validateRestoreManifestObjects(objects) {
  if (!Array.isArray(objects)) {
    throw new Error('RESTORE_MANIFEST: storage.objects must be an array.');
  }

  const seen = new Set();
  const normalized = [];
  for (const obj of objects) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      throw new Error('RESTORE_MANIFEST: Invalid object entry.');
    }
    const bucket = String(obj.bucket || '').trim();
    if (!bucket || !/^[a-z0-9][a-z0-9._-]{0,62}$/i.test(bucket)) {
      throw new Error(`RESTORE_MANIFEST: Invalid bucket name "${bucket}".`);
    }
    const objectPath = assertSafeRelativePath(String(obj.path || ''));
    const canonicalKey = `${bucket}/${objectPath}`;
    if (seen.has(canonicalKey)) {
      throw new Error(`RESTORE_MANIFEST_DUPLICATE: Duplicate object path "${canonicalKey}".`);
    }
    seen.add(canonicalKey);

    if (typeof obj.size !== 'number' || !Number.isInteger(obj.size) || obj.size < 0) {
      throw new Error(`RESTORE_MANIFEST: Invalid size metadata for "${canonicalKey}".`);
    }
    if (typeof obj.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(obj.sha256)) {
      throw new Error(`RESTORE_MANIFEST: Invalid SHA-256 checksum for "${canonicalKey}".`);
    }
    const mimeType = validateMimeType(obj.mimeType);

    normalized.push({
      bucket,
      path: objectPath,
      relativePath: canonicalKey,
      size: obj.size,
      sha256: obj.sha256.toLowerCase(),
      mimeType,
    });
  }

  return normalized;
}

/**
 * Inspects a `.tar.gz` archive using `tar -tzvf` with `LC_ALL=C` before extracting anything (M-01).
 * Rejects path traversal, absolute paths, symlinks, hardlinks, special nodes, duplicates,
 * excessive entry counts, and excessive uncompressed byte totals.
 */
export function inspectTarArchiveEntries(
  archivePath,
  {
    maxEntries = DEFAULT_MAX_ARCHIVE_ENTRIES,
    maxUncompressedBytes = DEFAULT_MAX_UNCOMPRESSED_BYTES,
  } = {}
) {
  if (!fs.existsSync(archivePath)) {
    throw new Error(`RESTORE_ARCHIVE: Archive not found: ${archivePath}`);
  }
  const listing = execFileSync('tar', ['-tzvf', archivePath], {
    stdio: 'pipe',
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
    env: { ...process.env, LC_ALL: 'C', LANG: 'C' },
  });

  const fileEntries = [];
  const seenFiles = new Set();
  let totalEntries = 0;
  let totalUncompressedBytes = 0;

  for (const rawLine of listing.split('\n')) {
    const line = rawLine.trimEnd();
    if (!line) continue;

    const typeChar = line[0];
    if (typeChar === 'l' || typeChar === 'h') {
      throw new Error('RESTORE_ARCHIVE_UNSAFE: Archive contains symlink or hardlink entry.');
    }
    if (typeChar === 'c' || typeChar === 'b' || typeChar === 'p') {
      throw new Error('RESTORE_ARCHIVE_UNSAFE: Archive contains special device/FIFO entry.');
    }
    if (typeChar !== '-' && typeChar !== 'd') {
      throw new Error(`RESTORE_ARCHIVE_UNSAFE: Unsupported tar entry type "${typeChar}".`);
    }

    const parts = line.split(/\s+/);
    if (parts.length < 9) {
      throw new Error('RESTORE_ARCHIVE_UNSAFE: Unrecognized tar listing entry.');
    }

    const rawSize = parts[4];
    const parsedSize = Number.parseInt(rawSize, 10);
    if (!Number.isFinite(parsedSize) || parsedSize < 0) {
      throw new Error('RESTORE_ARCHIVE_UNSAFE: Invalid tar entry size metadata.');
    }

    let rawName = line.replace(/^\S+(?:\s+\S+){7}\s+/, '').replace(/^\.\//, '');
    if (!rawName || rawName === '.') continue;

    totalEntries++;
    if (totalEntries > maxEntries) {
      throw new Error(`RESTORE_ARCHIVE_LIMIT: Archive exceeds maximum entry count (${maxEntries}).`);
    }

    if (rawName.endsWith('/')) {
      rawName = rawName.slice(0, -1);
      if (rawName) assertSafeRelativePath(rawName);
      continue;
    }

    totalUncompressedBytes += parsedSize;
    if (totalUncompressedBytes > maxUncompressedBytes) {
      throw new Error(
        `RESTORE_ARCHIVE_LIMIT: Archive uncompressed size exceeds limit (${maxUncompressedBytes} bytes).`
      );
    }

    const safeName = assertSafeRelativePath(rawName);
    if (seenFiles.has(safeName)) {
      throw new Error(`RESTORE_ARCHIVE_DUPLICATE: Duplicate archive entry "${safeName}".`);
    }
    seenFiles.add(safeName);
    fileEntries.push(safeName);
  }

  return fileEntries;
}

/**
 * Default HTTP Storage restore client backed by Supabase Storage REST API.
 * - Sets `redirect: 'error'` so Authorization / apikey headers can never follow redirects (H-01).
 * - Sets `AbortSignal.timeout(timeoutMs)` (default 30s) (H-01).
 * - Credentials are sent strictly in HTTP headers and redacted on errors.
 */
export function createSupabaseRestoreClient({
  targetUrl,
  serviceRoleKey,
  allowNonLocalTarget = false,
  timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
}) {
  const baseUrl = assertSafeRestoreTarget(targetUrl, { allowNonLocalTarget });
  if (!serviceRoleKey || typeof serviceRoleKey !== 'string') {
    throw new Error('RESTORE_CLIENT: serviceRoleKey is required.');
  }

  async function safeFetch(url, init) {
    try {
      return await fetch(url, {
        ...init,
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      const name = err instanceof Error ? err.name : 'Error';
      const msg = redactSecrets(err instanceof Error ? err.message : String(err), [serviceRoleKey]);
      const causeMsg = redactSecrets(
        err && typeof err === 'object' && 'cause' in err && err.cause instanceof Error
          ? err.cause.message
          : '',
        [serviceRoleKey]
      );
      if (name === 'TimeoutError' || name === 'AbortError') {
        throw new Error(`RESTORE_HTTP_TIMEOUT: Request timed out after ${timeoutMs}ms.`);
      }
      if (/redirect/i.test(msg) || /redirect/i.test(causeMsg)) {
        throw new Error('RESTORE_HTTP_REDIRECT_BLOCKED: Refusing to follow redirect during Storage restore.');
      }
      throw new Error(`RESTORE_HTTP_NETWORK_ERROR: ${msg}`);
    }
  }

  return {
    async objectExists({ bucket, objectPath }) {
      const encodedPath = objectPath
        .split('/')
        .map((s) => encodeURIComponent(s))
        .join('/');
      const res = await safeFetch(
        `${baseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${encodedPath}`,
        {
          method: 'HEAD',
          headers: {
            Authorization: `Bearer ${serviceRoleKey}`,
            apikey: serviceRoleKey,
          },
        }
      );
      if (res.status >= 300 && res.status < 400) {
        throw new Error(`RESTORE_HTTP_REDIRECT_BLOCKED: Unexpected redirect (${res.status}).`);
      }
      if (res.status === 404) return false;
      if (res.ok) return true;
      throw new Error(`RESTORE_CHECK_HTTP_${res.status}`);
    },

    async uploadObject({ bucket, objectPath, buffer, contentType, allowOverwrite }) {
      const validatedMime = validateMimeType(contentType);
      const encodedPath = objectPath
        .split('/')
        .map((s) => encodeURIComponent(s))
        .join('/');
      const res = await safeFetch(
        `${baseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${encodedPath}`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${serviceRoleKey}`,
            apikey: serviceRoleKey,
            'Content-Type': validatedMime,
            'x-upsert': allowOverwrite ? 'true' : 'false',
          },
          body: new Uint8Array(buffer),
        }
      );
      if (res.status >= 300 && res.status < 400) {
        throw new Error(`RESTORE_HTTP_REDIRECT_BLOCKED: Unexpected redirect (${res.status}).`);
      }
      if (res.status === 409) {
        return { conflict: true };
      }
      if (!res.ok) {
        throw new Error(`RESTORE_UPLOAD_HTTP_${res.status}`);
      }
      return { conflict: false };
    },
  };
}

/**
 * Two-phase Storage restore from an already-decrypted `.tar.gz` archive and manifest (H-02).
 *
 * Security precondition (archive immutability):
 * - Store `archivePath` inside a protected `0700` directory not writable by untrusted processes.
 * - The archive file must remain unchanged between `tar -tzvf` inspection and `tar -xzf` extraction.
 *
 * - Phase A: Validate manifest, archive entries, extraction, non-symlink file type, sizes,
 *   and SHA-256 for 100% of objects. Zero uploads happen if ANY object fails Phase A.
 * - Phase B: Upload objects sequentially with overwrite protection; attach `partialReport`
 *   if an upload fails mid-batch.
 * Defaults to `dryRun: true` and `allowOverwrite: false`.
 */
export async function restoreStorageFromArchive({
  archivePath,
  manifest,
  targetUrl,
  serviceRoleKey,
  storageClient,
  dryRun = true,
  allowOverwrite = false,
  allowNonLocalTarget = false,
  maxArchiveEntries = DEFAULT_MAX_ARCHIVE_ENTRIES,
  maxUncompressedBytes = DEFAULT_MAX_UNCOMPRESSED_BYTES,
  timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
  tempRootDir = os.tmpdir(),
}) {
  if (!manifest || typeof manifest !== 'object' || !manifest.storage || typeof manifest.storage !== 'object') {
    throw new Error('RESTORE_MANIFEST: Missing manifest.storage section.');
  }
  const manifestObjects = validateRestoreManifestObjects(manifest.storage.objects);

  if (!dryRun || targetUrl) {
    assertSafeRestoreTarget(targetUrl, { allowNonLocalTarget });
  }

  const archiveEntries = inspectTarArchiveEntries(archivePath, {
    maxEntries: maxArchiveEntries,
    maxUncompressedBytes,
  });
  const archiveSet = new Set(archiveEntries);
  const manifestSet = new Set(manifestObjects.map((o) => o.relativePath));

  const missingInArchive = manifestObjects
    .filter((o) => !archiveSet.has(o.relativePath))
    .map((o) => o.relativePath);
  const missingInManifest = archiveEntries.filter((p) => !manifestSet.has(p));

  if (missingInArchive.length > 0) {
    throw new Error(`RESTORE_MISSING_IN_ARCHIVE: ${missingInArchive.join(', ')}`);
  }

  const client =
    storageClient ||
    (!dryRun
      ? createSupabaseRestoreClient({
          targetUrl,
          serviceRoleKey,
          allowNonLocalTarget,
          timeoutMs,
        })
      : null);

  const stagingDir = fs.mkdtempSync(path.join(tempRootDir, 'ysm-storage-restore-'));
  ensureSecureDir(stagingDir);

  let cleanedUp = false;
  const cleanupStaging = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    try {
      fs.rmSync(stagingDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup failure
    }
  };

  // L-01: Safe SIGINT / SIGTERM cleanup handlers matching runner.mjs conventions
  const onSignal = (sig) => {
    cleanupStaging();
    process.exit(sig === 'SIGINT' ? 130 : 143);
  };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);

  const report = {
    dryRun: Boolean(dryRun),
    allowOverwrite: Boolean(allowOverwrite),
    totalManifestObjects: manifestObjects.length,
    verified: [],
    planned: [],
    uploaded: [],
    conflicts: [],
    skipped: [],
    untrackedInArchive: missingInManifest,
  };

  try {
    execFileSync('tar', ['-xzf', archivePath, '-C', stagingDir], {
      stdio: 'pipe',
      env: { ...process.env, LC_ALL: 'C', LANG: 'C' },
    });

    // PHASE A — Complete validation of 100% of objects BEFORE any upload begins
    const verifiedItems = [];
    for (const obj of manifestObjects) {
      const fullPath = resolveContainedPath(stagingDir, obj.relativePath);
      if (!fs.existsSync(fullPath)) {
        throw new Error(`RESTORE_MISSING_EXTRACTED: ${obj.relativePath}`);
      }
      const stat = fs.lstatSync(fullPath);
      if (stat.isSymbolicLink() || !stat.isFile()) {
        throw new Error(`RESTORE_UNSAFE_FILE: ${obj.relativePath}`);
      }
      if (stat.size !== obj.size) {
        throw new Error(
          `RESTORE_SIZE_MISMATCH: ${obj.relativePath} (expected ${obj.size}, got ${stat.size})`
        );
      }
      const actualSha = sha256File(fullPath);
      if (actualSha !== obj.sha256) {
        throw new Error(`RESTORE_SHA256_MISMATCH: ${obj.relativePath}`);
      }

      report.verified.push(obj.relativePath);
      verifiedItems.push({ obj, fullPath });
    }

    if (dryRun) {
      for (const { obj } of verifiedItems) {
        report.planned.push({
          bucket: obj.bucket,
          path: obj.path,
          size: obj.size,
          mimeType: obj.mimeType,
        });
      }
      return report;
    }

    // PHASE B — Upload only after Phase A succeeded for every single object
    for (let i = 0; i < verifiedItems.length; i++) {
      const { obj, fullPath } = verifiedItems[i];
      try {
        const exists = await client.objectExists({ bucket: obj.bucket, objectPath: obj.path });
        if (exists && !allowOverwrite) {
          report.conflicts.push(obj.relativePath);
          report.skipped.push(obj.relativePath);
          continue;
        }

        const buffer = fs.readFileSync(fullPath);
        const res = await client.uploadObject({
          bucket: obj.bucket,
          objectPath: obj.path,
          buffer,
          contentType: obj.mimeType,
          allowOverwrite,
        });
        if (res?.conflict && !allowOverwrite) {
          report.conflicts.push(obj.relativePath);
          report.skipped.push(obj.relativePath);
        } else {
          report.uploaded.push({
            bucket: obj.bucket,
            path: obj.path,
            size: obj.size,
            mimeType: obj.mimeType,
          });
        }
      } catch (uploadErr) {
        const safeMsg = redactSecrets(
          uploadErr instanceof Error ? uploadErr.message : String(uploadErr),
          [serviceRoleKey]
        );
        const err = new Error(`RESTORE_PARTIAL_FAILURE: ${safeMsg}`);
        err.partialReport = {
          uploaded: report.uploaded,
          conflicts: report.conflicts,
          failedObject: obj.relativePath,
          remainingObjects: verifiedItems.slice(i + 1).map((item) => item.obj.relativePath),
        };
        throw err;
      }
    }

    return report;
  } catch (err) {
    if (err && typeof err === 'object' && 'partialReport' in err) {
      throw err;
    }
    const safeMsg = redactSecrets(err instanceof Error ? err.message : String(err), [serviceRoleKey]);
    throw new Error(safeMsg);
  } finally {
    process.removeListener('SIGINT', onSignal);
    process.removeListener('SIGTERM', onSignal);
    cleanupStaging();
  }
}
