/**
 * Classifies a UTC date into GFS retention tier:
 * - monthly: 1st day of month (UTC)
 * - weekly: Sunday (day 0 UTC)
 * - daily: all other days
 */
export function classifyGfsTier(dateUtc = new Date()) {
  if (dateUtc.getUTCDate() === 1) return 'monthly';
  if (dateUtc.getUTCDay() === 0) return 'weekly';
  return 'daily';
}

/**
 * Builds immutable GFS destination object keys for Backblaze B2 (not uploaded in Phase D.4).
 */
export function buildGfsPaths({ runId, dateUtc = new Date(), tier = classifyGfsTier(dateUtc) }) {
  const yyyy = String(dateUtc.getUTCFullYear());
  const mm = String(dateUtc.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dateUtc.getUTCDate()).padStart(2, '0');
  const dateFolder = `${yyyy}${mm}${dd}`;
  const prefix = `${tier}/${dateFolder}/${runId}`;

  return {
    tier,
    prefix,
    dbDumpKey: `${prefix}/ysm_db_${runId}.dump.age`,
    dbSchemaKey: `${prefix}/ysm_schema_${runId}.sql.age`,
    storageArchiveKey: `${prefix}/ysm_storage_${runId}.tar.gz.age`,
    manifestKey: `${prefix}/backup-manifest_${runId}.json.age`,
    heartbeatKey: 'health/last_success.json',
  };
}

/**
 * Optional future content-addressed deduplication key layout (used when Storage > 350 MB).
 */
export function buildDedupBlobKey(sha256Hex) {
  if (!/^[a-f0-9]{64}$/i.test(sha256Hex)) {
    throw new Error('RETENTION: Invalid SHA-256 hex for dedup blob key.');
  }
  const lower = sha256Hex.toLowerCase();
  return `dedup/blobs/${lower.slice(0, 2)}/${lower}.age`;
}
