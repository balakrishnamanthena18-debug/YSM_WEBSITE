import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { sha256Buffer, sha256File } from './integrity.mjs';
import { parseRetryAfterMs, withRetry } from './retry.mjs';
import { ensureSecureDir, resolveContainedPath, writeSecureFile } from './security.mjs';
import { listBucketObjectsRecursive } from './storage-traversal.mjs';

function makeHttpError(message, res) {
  const err = new Error(message);
  err.status = res.status;
  const retryAfterMs = parseRetryAfterMs(res.headers?.get?.('retry-after'));
  if (retryAfterMs !== null) {
    err.retryAfterMs = retryAfterMs;
  }
  return err;
}

/**
 * Creates a read-only Supabase Storage REST client with timeouts and bounded transient retries.
 */
export function createSupabaseStorageClient({
  supabaseUrl,
  serviceRoleKey,
  timeoutMs = 30_000,
  maxAttempts = 3,
  baseDelayMs = 100,
}) {
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error('STORAGE_CLIENT: supabaseUrl and serviceRoleKey are required.');
  }
  const baseUrl = supabaseUrl.replace(/\/+$/, '');

  return {
    async listPage({ bucket, prefix, limit, offset }) {
      return await withRetry(
        async ({ signal }) => {
          const res = await fetch(`${baseUrl}/storage/v1/object/list/${encodeURIComponent(bucket)}`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${serviceRoleKey}`,
              apikey: serviceRoleKey,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ prefix, limit, offset, sortBy: { column: 'name', order: 'asc' } }),
            signal,
          });
          if (!res.ok) {
            throw makeHttpError(`STORAGE_LIST_HTTP_${res.status} for ${bucket}/${prefix}`, res);
          }
          return await res.json();
        },
        { maxAttempts, baseDelayMs, timeoutMs, label: `list:${bucket}/${prefix}` }
      );
    },

    async downloadObject({ bucket, objectPath }) {
      return await withRetry(
        async ({ signal }) => {
          const encodedPath = objectPath
            .split('/')
            .map((s) => encodeURIComponent(s))
            .join('/');
          const res = await fetch(
            `${baseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${encodedPath}`,
            {
              method: 'GET',
              headers: {
                Authorization: `Bearer ${serviceRoleKey}`,
                apikey: serviceRoleKey,
              },
              signal,
            }
          );
          if (!res.ok) {
            throw makeHttpError(`STORAGE_DOWNLOAD_HTTP_${res.status} for ${bucket}/${objectPath}`, res);
          }
          const arr = await res.arrayBuffer();
          return Buffer.from(arr);
        },
        { maxAttempts, baseDelayMs, timeoutMs, label: `download:${bucket}/${objectPath}` }
      );
    },
  };
}

/**
 * Exports all objects and empty directories from the specified buckets into stagingDir,
 * rejects unknown/missing object sizes, verifies exact byte lengths and exported-vs-listed counts,
 * and creates a compressed tarball.
 */
export async function exportStorageBuckets({
  buckets = ['learning-resources', 'placement-assets'],
  client,
  stagingDir,
  outputDir,
  runId,
  pageSize = 1000,
}) {
  ensureSecureDir(stagingDir);
  ensureSecureDir(outputDir);

  const exportedObjects = [];
  let totalUniqueListed = 0;

  for (const bucket of buckets) {
    ensureSecureDir(resolveContainedPath(stagingDir, bucket));
    const { objects, uniqueListedCount, emptyFolders } = await listBucketObjectsRecursive(
      client.listPage,
      bucket,
      { pageSize }
    );
    totalUniqueListed += uniqueListedCount;

    for (const emptyRel of emptyFolders) {
      const targetDir = resolveContainedPath(stagingDir, `${bucket}/${emptyRel}`);
      ensureSecureDir(targetDir);
    }

    for (const obj of objects) {
      const relativePath = `${bucket}/${obj.path}`;
      if (typeof obj.size !== 'number' || !Number.isFinite(obj.size) || obj.size < 0) {
        throw new Error(`STORAGE_INVALID_SIZE: Missing or invalid size metadata for ${relativePath}`);
      }

      const targetFile = resolveContainedPath(stagingDir, relativePath);
      ensureSecureDir(path.dirname(targetFile));

      const data = await client.downloadObject({ bucket, objectPath: obj.path });
      if (data.length !== obj.size) {
        throw new Error(
          `STORAGE_PARTIAL_DOWNLOAD: ${relativePath} expected ${obj.size} bytes, got ${data.length}`
        );
      }

      writeSecureFile(targetFile, data);
      const sha256 = sha256Buffer(data);

      exportedObjects.push({
        bucket,
        path: obj.path,
        relativePath,
        size: data.length,
        mimeType: obj.mimeType,
        updatedAt: obj.updatedAt,
        sha256,
      });
    }
  }

  if (exportedObjects.length !== totalUniqueListed) {
    throw new Error(
      `STORAGE_COUNT_MISMATCH: Exported ${exportedObjects.length} objects, expected ${totalUniqueListed}.`
    );
  }

  const archiveFileName = `ysm_storage_${runId}.tar.gz`;
  const archivePath = path.join(outputDir, archiveFileName);
  execFileSync('tar', ['-czf', archivePath, '-C', stagingDir, '.'], { stdio: 'pipe' });
  fs.chmodSync(archivePath, 0o600);

  return {
    archiveFileName,
    archivePath,
    archiveBytes: fs.statSync(archivePath).size,
    archiveSha256: sha256File(archivePath),
    objects: exportedObjects,
  };
}
