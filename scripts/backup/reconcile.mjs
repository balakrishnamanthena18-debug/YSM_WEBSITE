import { Pool } from 'pg';

// Verified Supabase Root 2021 CA (matches src/lib/db/postgres.ts)
export const SUPABASE_ROOT_CA = `-----BEGIN CERTIFICATE-----
MIIDxDCCAqygAwIBAgIUbLxMod62P2ktCiAkxnKJwtE9VPYwDQYJKoZIhvcNAQEL
BQAwazELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5l
dyBDYXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJh
c2UgUm9vdCAyMDIxIENBMB4XDTIxMDQyODEwNTY1M1oXDTMxMDQyNjEwNTY1M1ow
azELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5ldyBD
YXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJhc2Ug
Um9vdCAyMDIxIENBMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAqQXW
QyHOB+qR2GJobCq/CBmQ40G0oDmCC3mzVnn8sv4XNeWtE5XcEL0uVih7Jo4Dkx1Q
DmGHBH1zDfgs2qXiLb6xpw/CKQPypZW1JssOTMIfQppNQ87K75Ya0p25Y3ePS2t2
GtvHxNjUV6kjOZjEn2yWEcBdpOVCUYBVFBNMB4YBHkNRDa/+S4uywAoaTWnCJLUi
cvTlHmMw6xSQQn1UfRQHk50DMCEJ7Cy1RxrZJrkXXRP3LqQL2ijJ6F4yMfh+Gyb4
O4XajoVj/+R4GwywKYrrS8PrSNtwxr5StlQO8zIQUSMiq26wM8mgELFlS/32Uclt
NaQ1xBRizkzpZct9DwIDAQABo2AwXjALBgNVHQ8EBAMCAQYwHQYDVR0OBBYEFKjX
uXY32CztkhImng4yJNUtaUYsMB8GA1UdIwQYMBaAFKjXuXY32CztkhImng4yJNUt
aUYsMA8GA1UdEwEB/wQFMAMBAf8wDQYJKoZIhvcNAQELBQADggEBAB8spzNn+4VU
tVxbdMaX+39Z50sc7uATmus16jmmHjhIHz+l/9GlJ5KqAMOx26mPZgfzG7oneL2b
VW+WgYUkTT3XEPFWnTp2RJwQao8/tYPXWEJDc0WVQHrpmnWOFKU/d3MqBgBm5y+6
jB81TU/RG2rVerPDWP+1MMcNNy0491CTL5XQZ7JfDJJ9CCmXSdtTl4uUQnSuv/Qx
Cea13BX2ZgJc7Au30vihLhub52De4P/4gonKsNHYdbWjg7OWKwNv/zitGDVDB9Y2
CMTyZKG3XEu5Ghl1LEnI3QmEKsqaCLv12BnVjbkSeZsMnevJPs1Ye6TjjJwdik5P
o/bKiIz+Fq8=
-----END CERTIFICATE-----`;

/**
 * Builds an explicit node-postgres Pool configuration from a PostgreSQL URI without passing
 * `connectionString`, preventing `pg-connection-string` (`sslmode=require`) from overriding
 * the pinned `SUPABASE_ROOT_CA` and strict `rejectUnauthorized: true` TLS policy.
 */
export function createStrictSupabasePoolConfig(
  directDatabaseUrl,
  { ca = SUPABASE_ROOT_CA, connectionTimeoutMillis = 10_000 } = {}
) {
  if (!directDatabaseUrl) {
    throw new Error('RECONCILE_DB: directDatabaseUrl is required.');
  }
  const parsed = new URL(directDatabaseUrl);
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error('RECONCILE_DB: Invalid PostgreSQL URI protocol.');
  }

  return {
    host: parsed.hostname,
    port: Number.parseInt(parsed.port || '5432', 10),
    database: parsed.pathname.replace(/^\//, '') || 'postgres',
    user: parsed.username ? decodeURIComponent(parsed.username) : undefined,
    password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
    ssl: {
      ca,
      rejectUnauthorized: true,
    },
    max: 2,
    connectionTimeoutMillis,
  };
}

const PLACEMENT_PUBLIC_MARKER = '/storage/v1/object/public/placement-assets/';

/**
 * Safely parses a `placement_profiles` asset URL.
 * - Returns `{ kind: 'storage', bucket: 'placement-assets', path }` for valid Supabase placement URLs.
 * - Returns `{ kind: 'local' }` for allowlisted local `/logos/...` paths.
 * - Returns `{ kind: 'external' }` for valid external HTTPS URLs (never leaked with query params).
 * - Returns `{ kind: 'malformed', reason }` for unsafe or broken URLs.
 */
export function extractPlacementAssetRef(rawUrl) {
  if (rawUrl === null || rawUrl === undefined) return { kind: 'empty' };
  const trimmed = String(rawUrl).trim();
  if (!trimmed) return { kind: 'empty' };

  if (trimmed.includes('\0') || trimmed.includes('\\') || trimmed.includes('..')) {
    return { kind: 'malformed', reason: 'unsafe_path_sequence' };
  }
  if (/^\/logos\/(?:tools\/)?[a-zA-Z0-9_-]+\.(png|jpg|jpeg|webp|svg)$/.test(trimmed)) {
    return { kind: 'local' };
  }

  // L-02: Decode raw URL BEFORE `new URL()` can silently normalize `%2e%2e` away!
  let decodedRaw;
  try {
    decodedRaw = decodeURIComponent(trimmed.split('?')[0].split('#')[0]);
  } catch {
    return { kind: 'malformed', reason: 'invalid_percent_encoding' };
  }
  if (decodedRaw.includes('\0') || decodedRaw.includes('\\')) {
    return { kind: 'malformed', reason: 'unsafe_decoded_character' };
  }
  if (decodedRaw.split('/').some((seg) => seg === '..' || seg === '.')) {
    return { kind: 'malformed', reason: 'encoded_path_traversal' };
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { kind: 'malformed', reason: 'invalid_url' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { kind: 'malformed', reason: 'disallowed_protocol' };
  }

  // L-02: Decode URL path safely to catch percent-encoded traversal (e.g. %2e%2e, %5c, %00)
  let decodedPathname;
  try {
    decodedPathname = decodeURIComponent(parsed.pathname);
  } catch {
    return { kind: 'malformed', reason: 'invalid_percent_encoding' };
  }

  if (decodedPathname.includes('\0') || decodedPathname.includes('\\')) {
    return { kind: 'malformed', reason: 'unsafe_decoded_character' };
  }
  if (decodedPathname.split('/').some((seg) => seg === '..' || seg === '.')) {
    return { kind: 'malformed', reason: 'encoded_path_traversal' };
  }

  const markerIdx = decodedPathname.indexOf(PLACEMENT_PUBLIC_MARKER);
  if (markerIdx !== -1) {
    const objectPath = decodedPathname.slice(markerIdx + PLACEMENT_PUBLIC_MARKER.length);
    if (
      !objectPath ||
      objectPath.startsWith('/') ||
      objectPath.split('/').some((s) => !s || s === '.' || s === '..')
    ) {
      return { kind: 'malformed', reason: 'invalid_storage_path' };
    }
    return { kind: 'storage', bucket: 'placement-assets', path: objectPath };
  }

  return { kind: 'external' };
}

/**
 * Creates a read-only DB references provider for `executeBackupRun` using strict CA-pinned TLS.
 */
export function createDbReferencesProvider(directDatabaseUrl, options = {}) {
  const poolConfig = createStrictSupabasePoolConfig(directDatabaseUrl, options);
  return async () => {
    const pool = new Pool(poolConfig);
    try {
      const lr = await pool.query('SELECT storage_bucket, storage_path FROM public.lesson_resources;');
      const cq = await pool.query('SELECT storage_bucket, storage_path FROM public.storage_cleanup_queue;');

      let placementUrls = [];
      const ppReg = await pool.query(`SELECT to_regclass('public.placement_profiles')::text AS reg;`);
      if (ppReg.rows[0]?.reg) {
        const pp = await pool.query(
          'SELECT candidate_image_url, company_logo_url FROM public.placement_profiles;'
        );
        for (const row of pp.rows) {
          if (row.candidate_image_url) placementUrls.push(row.candidate_image_url);
          if (row.company_logo_url) placementUrls.push(row.company_logo_url);
        }
      }

      return {
        dbReferences: lr.rows.map((r) => ({ bucket: r.storage_bucket, path: r.storage_path })),
        pendingCleanupPaths: cq.rows.map((r) => ({ bucket: r.storage_bucket, path: r.storage_path })),
        placementUrls,
      };
    } finally {
      await pool.end();
    }
  };
}

/**
 * Reconciles database Storage references (lesson_resources + optional placement_profiles)
 * against exported Storage manifest items. Strictly read-only.
 */
export function reconcileDbAndStorage({
  dbReferences = [],
  storageObjects = [],
  pendingCleanupPaths = [],
  placementUrls = [],
}) {
  const exportedSet = new Set(storageObjects.map((o) => `${o.bucket}/${o.path}`));
  const cleanupSet = new Set(pendingCleanupPaths.map((p) => `${p.bucket}/${p.path}`));

  const missingReferences = [];
  for (const ref of dbReferences) {
    const key = `${ref.bucket}/${ref.path}`;
    if (!exportedSet.has(key) && !cleanupSet.has(key)) {
      missingReferences.push(key);
    }
  }

  // Reconcile placement_profiles URLs against placement-assets objects
  const referencedPlacementSet = new Set();
  const malformedPlacementUrls = [];
  let externalPlacementUrlsCount = 0;

  for (const rawUrl of placementUrls) {
    const parsed = extractPlacementAssetRef(rawUrl);
    if (parsed.kind === 'storage') {
      const key = `${parsed.bucket}/${parsed.path}`;
      referencedPlacementSet.add(key);
      if (!exportedSet.has(key) && !cleanupSet.has(key)) {
        missingReferences.push(key);
      }
    } else if (parsed.kind === 'external') {
      externalPlacementUrlsCount++;
    } else if (parsed.kind === 'malformed') {
      malformedPlacementUrls.push(parsed.reason);
    }
  }

  const orphanedPlacementObjects = [];
  for (const obj of storageObjects) {
    if (obj.bucket === 'placement-assets') {
      const key = `${obj.bucket}/${obj.path}`;
      if (!referencedPlacementSet.has(key) && !cleanupSet.has(key)) {
        orphanedPlacementObjects.push(key);
      }
    }
  }

  return {
    ok: missingReferences.length === 0 && malformedPlacementUrls.length === 0,
    totalReferenced: dbReferences.length + referencedPlacementSet.size,
    totalExported: storageObjects.length,
    missingReferences: Array.from(new Set(missingReferences)),
    placementSummary: {
      referencedStorageCount: referencedPlacementSet.size,
      externalUrlsCount: externalPlacementUrlsCount,
      malformedUrls: malformedPlacementUrls,
      orphanedObjects: orphanedPlacementObjects,
    },
  };
}
