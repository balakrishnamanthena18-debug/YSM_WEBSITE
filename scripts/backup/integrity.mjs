import crypto from 'node:crypto';
import fs from 'node:fs';
import { resolveContainedPath } from './security.mjs';

export function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.allocUnsafe(64 * 1024);
    let bytesRead = 0;
    while ((bytesRead = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(buf.subarray(0, bytesRead));
    }
    return hash.digest('hex');
  } finally {
    fs.closeSync(fd);
  }
}

export function buildBackupManifest({
  runId,
  tier,
  t0DbStartedAt,
  t1StorageStartedAt,
  completedAt,
  database,
  storage,
  reconciliation,
}) {
  return {
    schemaVersion: 1,
    runId,
    tier,
    timestamps: {
      t0DbStartedAt,
      t1StorageStartedAt,
      completedAt,
    },
    database: {
      dumpFile: database.dumpFileName,
      dumpSha256: database.dumpSha256,
      dumpBytes: database.dumpBytes,
      schemaFile: database.schemaFileName,
      schemaSha256: database.schemaSha256,
    },
    storage: {
      archiveFile: storage.archiveFileName,
      archiveSha256: storage.archiveSha256,
      archiveBytes: storage.archiveBytes,
      objectCount: storage.objects.length,
      totalRawBytes: storage.objects.reduce((acc, o) => acc + o.size, 0),
      objects: storage.objects,
    },
    reconciliation,
  };
}

export function verifyStorageManifestFiles(objects, stagingDir) {
  for (const item of objects) {
    const fullPath = resolveContainedPath(stagingDir, item.relativePath);
    if (!fs.existsSync(fullPath)) {
      throw new Error(`INTEGRITY: Missing exported Storage file: ${item.relativePath}`);
    }
    const stat = fs.statSync(fullPath);
    if (stat.size !== item.size) {
      throw new Error(
        `INTEGRITY: Size mismatch for ${item.relativePath} (expected ${item.size}, got ${stat.size})`
      );
    }
    const actualSha = sha256File(fullPath);
    if (actualSha !== item.sha256) {
      throw new Error(`INTEGRITY: SHA-256 mismatch for ${item.relativePath}`);
    }
  }
}

/**
 * Computes and returns { fileName, path, bytes, sha256 } for an encrypted .age artifact.
 */
export function buildEncryptedArtifactRecord(filePath) {
  const stat = fs.statSync(filePath);
  if (!stat.isFile() || stat.size === 0) {
    throw new Error(`INTEGRITY: Encrypted artifact missing or empty: ${filePath}`);
  }
  return {
    fileName: filePath.split('/').pop(),
    path: filePath,
    bytes: stat.size,
    sha256: sha256File(filePath),
  };
}

/**
 * Verifies every encrypted artifact's existence, byte length, and SHA-256 checksum
 * before publishing COMPLETE.json or before decryption.
 */
export function verifyEncryptedArtifacts(encryptedArtifacts) {
  for (const [key, record] of Object.entries(encryptedArtifacts || {})) {
    if (!record || !record.path || !record.sha256) {
      throw new Error(`INTEGRITY: Missing encrypted artifact metadata for ${key}`);
    }
    if (!fs.existsSync(record.path)) {
      throw new Error(`INTEGRITY: Encrypted artifact missing on disk: ${record.path}`);
    }
    const stat = fs.statSync(record.path);
    if (stat.size !== record.bytes) {
      throw new Error(
        `INTEGRITY: Ciphertext byte mismatch for ${key} (expected ${record.bytes}, got ${stat.size})`
      );
    }
    const actualSha = sha256File(record.path);
    if (actualSha !== record.sha256) {
      throw new Error(`INTEGRITY: Ciphertext SHA-256 mismatch for ${key}`);
    }
  }
}
