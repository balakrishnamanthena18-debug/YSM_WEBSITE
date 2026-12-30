import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { encryptFileWithAge, validatePublicAgeRecipient } from './encryption.mjs';
import {
  writeAtomicHeartbeat,
  writeCompletionMarker,
  writeFailureDiagnostic,
} from './heartbeat.mjs';
import {
  buildBackupManifest,
  buildEncryptedArtifactRecord,
  verifyEncryptedArtifacts,
  verifyStorageManifestFiles,
} from './integrity.mjs';
import { sendBackupNotification } from './notify.mjs';
import { runPostgresBackup } from './postgres-backup.mjs';
import { reconcileDbAndStorage } from './reconcile.mjs';
import { buildGfsPaths, classifyGfsTier } from './retention.mjs';
import {
  acquireRunLock,
  ensureSecureDir,
  isPidAlive,
  releaseRunLock,
  resolveContainedPath,
  validateRunId,
  writeSecureFile,
} from './security.mjs';
import { exportStorageBuckets } from './storage-export.mjs';

/**
 * Safely cleans up abandoned staging directories from prior crashed runs.
 * Never deletes a directory belonging to an active process.
 */
export function cleanupAbandonedStaging(stagingRootDir, { staleTtlMs = 2 * 60 * 60 * 1000 } = {}) {
  if (!fs.existsSync(stagingRootDir)) return [];
  const cleaned = [];
  for (const entry of fs.readdirSync(stagingRootDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const dirPath = resolveContainedPath(stagingRootDir, entry.name);
    const ownerFile = path.join(dirPath, '.staging_owner.json');
    let canDelete = true;

    if (fs.existsSync(ownerFile)) {
      try {
        const owner = JSON.parse(fs.readFileSync(ownerFile, 'utf8'));
        const ageMs = Date.now() - Date.parse(owner.startedAt || '');
        if (
          owner.hostname === os.hostname() &&
          isPidAlive(owner.pid) &&
          Number.isFinite(ageMs) &&
          ageMs <= staleTtlMs
        ) {
          canDelete = false;
        }
      } catch {
        canDelete = true;
      }
    }

    if (canDelete) {
      fs.rmSync(dirPath, { recursive: true, force: true });
      cleaned.push(entry.name);
    }
  }
  return cleaned;
}

/**
 * Runs the complete Phase D.6 hardened backup pipeline:
 * 1. Validate runId & public age recipient
 * 2. Exclusive run lock (with stale-lock recovery & owner verification)
 * 3. Safe abandoned-staging cleanup from prior crashed runs
 * 4. T0 PostgreSQL `--schema=public` dump (libpq env vars, no CLI credentials)
 * 5. T1 Recursive Supabase Storage export + count/size/SHA-256 verification
 * 6. DB-to-Storage reference reconciliation
 * 7. Manifest generation + `age` encryption + ciphertext SHA-256 verification
 * 8. Atomic COMPLETE.json & last_success.json heartbeat (ONLY after all artifacts verify)
 * 9. Guaranteed plaintext staging cleanup in `finally` and on SIGINT/SIGTERM
 */
export async function executeBackupRun({
  runId = `ysm_${new Date().toISOString().replace(/[-:T.]/g, '').slice(0, 15)}`,
  backupRootDir,
  directDatabaseUrl,
  storageClient,
  buckets = ['learning-resources', 'placement-assets'],
  publicAgeRecipient,
  dbReferencesProvider = async () => ({ dbReferences: [], pendingCleanupPaths: [] }),
  dateUtc = new Date(),
  notifyFn = sendBackupNotification,
  secretValues = [],
  pageSize = 1000,
  registerSignalHandlers = true,
}) {
  validateRunId(runId);
  validatePublicAgeRecipient(publicAgeRecipient);

  ensureSecureDir(backupRootDir);
  const lockPath = path.join(backupRootDir, '.backup.lock');
  const lockHandle = acquireRunLock(lockPath);

  const stagingRootDir = path.join(backupRootDir, 'staging');
  const stagingDir = path.join(stagingRootDir, runId);
  const storageStagingDir = path.join(stagingDir, 'storage_raw');
  const archiveDir = path.join(backupRootDir, 'archives', runId);
  const heartbeatPath = path.join(backupRootDir, 'health', 'last_success.json');
  const diagPath = path.join(backupRootDir, 'diagnostics', `${runId}_failure.json`);

  const secrets = [directDatabaseUrl, ...secretValues].filter(Boolean);
  let cleanedUp = false;

  const performCleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    try {
      if (fs.existsSync(stagingDir)) {
        fs.rmSync(stagingDir, { recursive: true, force: true });
      }
    } catch {}
    releaseRunLock(lockHandle);
  };

  const onSigInt = () => {
    performCleanup();
    process.exit(130);
  };
  const onSigTerm = () => {
    performCleanup();
    process.exit(143);
  };

  if (registerSignalHandlers) {
    process.once('SIGINT', onSigInt);
    process.once('SIGTERM', onSigTerm);
  }

  try {
    ensureSecureDir(stagingRootDir);
    cleanupAbandonedStaging(stagingRootDir);

    ensureSecureDir(stagingDir);
    writeSecureFile(
      path.join(stagingDir, '.staging_owner.json'),
      JSON.stringify({ pid: process.pid, hostname: os.hostname(), startedAt: new Date().toISOString() })
    );
    ensureSecureDir(storageStagingDir);
    ensureSecureDir(archiveDir);

    // T0: PostgreSQL Snapshot
    const t0DbStartedAt = new Date().toISOString();
    const dbResult = runPostgresBackup({
      directDatabaseUrl,
      outputDir: stagingDir,
      runId,
    });

    // T1: Supabase Storage Snapshot
    const t1StorageStartedAt = new Date().toISOString();
    const storageResult = await exportStorageBuckets({
      buckets,
      client: storageClient,
      stagingDir: storageStagingDir,
      outputDir: stagingDir,
      runId,
      pageSize,
    });

    verifyStorageManifestFiles(storageResult.objects, storageStagingDir);

    const { dbReferences, pendingCleanupPaths } = await dbReferencesProvider();
    const reconciliation = reconcileDbAndStorage({
      dbReferences,
      storageObjects: storageResult.objects,
      pendingCleanupPaths,
    });
    if (!reconciliation.ok) {
      throw new Error(
        `RECONCILIATION_FAILED: Missing Storage objects referenced in DB: ${reconciliation.missingReferences.join(', ')}`
      );
    }

    const tier = classifyGfsTier(dateUtc);
    const gfsPaths = buildGfsPaths({ runId, dateUtc, tier });
    const completedAt = new Date().toISOString();

    const manifest = buildBackupManifest({
      runId,
      tier,
      t0DbStartedAt,
      t1StorageStartedAt,
      completedAt,
      database: dbResult,
      storage: storageResult,
      reconciliation,
    });

    const manifestPlainPath = path.join(stagingDir, `backup-manifest_${runId}.json`);
    writeSecureFile(manifestPlainPath, JSON.stringify(manifest, null, 2));

    // Encrypt all artifacts with public age recipient & remove plaintext files
    const dbDumpPath = encryptFileWithAge({
      inputPath: dbResult.dumpPath,
      outputPath: path.join(archiveDir, `ysm_db_${runId}.dump.age`),
      publicRecipient: publicAgeRecipient,
    });
    const dbSchemaPath = encryptFileWithAge({
      inputPath: dbResult.schemaPath,
      outputPath: path.join(archiveDir, `ysm_schema_${runId}.sql.age`),
      publicRecipient: publicAgeRecipient,
    });
    const storageArchivePath = encryptFileWithAge({
      inputPath: storageResult.archivePath,
      outputPath: path.join(archiveDir, `ysm_storage_${runId}.tar.gz.age`),
      publicRecipient: publicAgeRecipient,
    });
    const manifestPath = encryptFileWithAge({
      inputPath: manifestPlainPath,
      outputPath: path.join(archiveDir, `backup-manifest_${runId}.json.age`),
      publicRecipient: publicAgeRecipient,
    });

    const encryptedArtifacts = {
      dbDump: buildEncryptedArtifactRecord(dbDumpPath),
      dbSchema: buildEncryptedArtifactRecord(dbSchemaPath),
      storageArchive: buildEncryptedArtifactRecord(storageArchivePath),
      manifest: buildEncryptedArtifactRecord(manifestPath),
    };

    // Verify all ciphertext SHA-256s BEFORE publishing COMPLETE.json or heartbeat
    verifyEncryptedArtifacts(encryptedArtifacts);

    const completionSummary = {
      status: 'SUCCESS',
      runId,
      tier,
      gfsPaths,
      timestamps: manifest.timestamps,
      database: manifest.database,
      storage: {
        archiveFile: manifest.storage.archiveFile,
        archiveSha256: manifest.storage.archiveSha256,
        objectCount: manifest.storage.objectCount,
        totalRawBytes: manifest.storage.totalRawBytes,
      },
      encryptedArtifacts,
    };

    writeCompletionMarker(path.join(archiveDir, 'COMPLETE.json'), completionSummary);
    writeAtomicHeartbeat(heartbeatPath, {
      lastSuccessRunId: runId,
      lastSuccessAt: completedAt,
      tier,
      dbDumpSha256: manifest.database.dumpSha256,
      storageArchiveSha256: manifest.storage.archiveSha256,
      storageObjectCount: manifest.storage.objectCount,
      encryptedArtifacts,
    });

    await notifyFn({ status: 'SUCCESS', runId, summary: manifest, secretValues: secrets });
    return completionSummary;
  } catch (err) {
    const diag = writeFailureDiagnostic(diagPath, err, secrets);
    await notifyFn({
      status: 'FAILURE',
      runId,
      errorMessage: diag.error,
      secretValues: secrets,
    }).catch(() => {});
    throw err;
  } finally {
    if (registerSignalHandlers) {
      process.removeListener('SIGINT', onSigInt);
      process.removeListener('SIGTERM', onSigTerm);
    }
    performCleanup();
  }
}
