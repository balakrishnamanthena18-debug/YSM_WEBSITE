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
      return {
        dbReferences: lr.rows.map((r) => ({ bucket: r.storage_bucket, path: r.storage_path })),
        pendingCleanupPaths: cq.rows.map((r) => ({ bucket: r.storage_bucket, path: r.storage_path })),
      };
    } finally {
      await pool.end();
    }
  };
}

/**
 * Reconciles database Storage references against exported Storage manifest items.
 * Accounts for objects queued in storage_cleanup_queue.
 */
export function reconcileDbAndStorage({
  dbReferences = [],
  storageObjects = [],
  pendingCleanupPaths = [],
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

  return {
    ok: missingReferences.length === 0,
    totalReferenced: dbReferences.length,
    totalExported: storageObjects.length,
    missingReferences,
  };
}
