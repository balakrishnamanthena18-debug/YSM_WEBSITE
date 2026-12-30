import fs from 'node:fs';
import path from 'node:path';
import { ensureSecureDir, redactSecrets, writeSecureFile } from './security.mjs';

/**
 * Atomically writes the backup success heartbeat ONLY after all stages complete cleanly.
 */
export function writeAtomicHeartbeat(heartbeatPath, payload) {
  ensureSecureDir(path.dirname(heartbeatPath));
  const tmpPath = `${heartbeatPath}.tmp.${process.pid}`;
  writeSecureFile(tmpPath, JSON.stringify(payload, null, 2));
  fs.renameSync(tmpPath, heartbeatPath);
}

/**
 * Atomically writes a completion marker file for an individual run.
 */
export function writeCompletionMarker(markerPath, summary) {
  ensureSecureDir(path.dirname(markerPath));
  const tmpPath = `${markerPath}.tmp.${process.pid}`;
  writeSecureFile(tmpPath, JSON.stringify(summary, null, 2));
  fs.renameSync(tmpPath, markerPath);
}

/**
 * Preserves redacted failure diagnostics without updating the success heartbeat.
 */
export function writeFailureDiagnostic(diagPath, err, secretValues = []) {
  ensureSecureDir(path.dirname(diagPath));
  const rawMsg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  const payload = {
    status: 'FAILED',
    timestamp: new Date().toISOString(),
    error: redactSecrets(rawMsg, secretValues),
  };
  writeSecureFile(diagPath, JSON.stringify(payload, null, 2));
  return payload;
}
