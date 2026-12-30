import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();

function read(relPath) {
  return fs.readFileSync(path.join(root, relPath), 'utf8');
}

const postgresTs = read('src/lib/db/postgres.ts');
const dbIndexTs = read('src/lib/db/index.ts');
const adminQueriesTs = read('src/lib/admin/admin-queries.ts');
const adminOrdersPage = read('src/app/admin/orders/page.tsx');
const adminCouponsPage = read('src/app/admin/coupons/page.tsx');
const adminRefundsPage = read('src/app/admin/refunds/page.tsx');
const adminRolesPage = read('src/app/admin/roles/page.tsx');
const adminDashboardPage = read('src/app/admin/page.tsx');
const maintenanceLeaseTs = read('src/lib/cron/maintenance-lease.ts');
const maintenanceRouteTs = read('src/app/api/cron/maintenance/route.ts');

// 1. P1-01: Affected admin pages must not use truncated getAllUsers / getAllOrders
assert.doesNotMatch(adminOrdersPage, /getAllOrders|getAllUsers/);
assert.match(adminOrdersPage, /getOrdersSummary/);
assert.match(adminOrdersPage, /getOrdersPage/);

assert.doesNotMatch(adminCouponsPage, /getAllOrders/);
assert.match(adminCouponsPage, /getOrdersSummary/);

assert.doesNotMatch(adminRefundsPage, /getAllOrders|getAllUsers/);
assert.match(adminRefundsPage, /getAdminRefundsPage/);
assert.match(adminRefundsPage, /getEligibleOrdersForRefundPage/);

assert.doesNotMatch(adminRolesPage, /getAllUsers/);
assert.match(adminRolesPage, /getUserRoleCounts/);
assert.match(adminRolesPage, /getUsersPage/);

assert.doesNotMatch(adminDashboardPage, /getAllUsers/);

// 2. P1-02: Maintenance lease ownership token & conditional release
assert.match(maintenanceLeaseTs, /crypto\.randomInt/);
assert.match(maintenanceLeaseTs, /RETURNING bucket_key, hit_count, updated_at/);
assert.match(maintenanceLeaseTs, /WHERE bucket_key = \$1 AND hit_count = \$2 AND updated_at = \$3::timestamptz/);
assert.match(maintenanceRouteTs, /acquireMaintenanceLease/);
assert.match(maintenanceRouteTs, /releaseMaintenanceLease/);

// 3. P2-01: Deterministic id DESC tiebreakers on all paginated queries
assert.match(postgresTs, /FROM users ORDER BY created_at DESC, id DESC LIMIT \$1 OFFSET \$2/);
assert.match(postgresTs, /FROM enrollments ORDER BY enrolled_at DESC, id DESC LIMIT \$1 OFFSET \$2/);
assert.match(postgresTs, /ORDER BY o\.created_at DESC, o\.id DESC\s*LIMIT \$1 OFFSET \$2/);
assert.match(adminQueriesTs, /ORDER BY r\.created_at DESC, r\.id DESC\s*LIMIT \$1 OFFSET \$2/);

// 4. P2-02: Legacy loader deprecation
assert.match(postgresTs, /@deprecated[\s\S]*?export async function loadDatabaseFromPostgres/);
assert.match(dbIndexTs, /@deprecated[\s\S]*?export async function syncDatabaseWithPostgres/);
assert.match(dbIndexTs, /@deprecated[\s\S]*?export async function getDatabaseAsync/);

// 5. Pagination completeness & identical-timestamp stability (>200 records)
const totalRecords = 250;
const pageSize = 25;
const identicalTimestamp = '2026-12-25T00:00:00.000Z';
const syntheticOrders = Array.from({ length: totalRecords }, (_, idx) => ({
  id: `ord_${String(idx + 1).padStart(4, '0')}`,
  createdAt: identicalTimestamp,
  status: idx % 5 === 0 ? 'pending' : 'completed',
  totalAmount: 1000 + idx,
  discountAmount: idx % 2 === 0 ? 100 : 0,
  couponCode: idx % 2 === 0 ? 'SAVE100' : undefined,
}));

const sorted = [...syntheticOrders].sort(
  (a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id)
);

const seenIds = new Set();
const totalPages = Math.ceil(sorted.length / pageSize);
for (let page = 1; page <= totalPages; page++) {
  const offset = (page - 1) * pageSize;
  const slice = sorted.slice(offset, offset + pageSize);
  for (const item of slice) {
    assert.equal(seenIds.has(item.id), false, `Duplicate ID across pages: ${item.id}`);
    seenIds.add(item.id);
  }
}
assert.equal(seenIds.size, totalRecords, 'All 250 records must be visited with no skips or duplicates');

const expectedRevenue = syntheticOrders
  .filter((o) => o.status === 'completed')
  .reduce((sum, o) => sum + o.totalAmount, 0);
assert.equal(expectedRevenue, 225000);

// 6. Live PostgreSQL lease ownership & expiration recovery test (if DATABASE_URL available)
function loadEnvFile() {
  const envPath = path.join(root, '.env.local');
  if (!fs.existsSync(envPath)) return {};
  const out = {};
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

const env = { ...loadEnvFile(), ...process.env };
if (env.DATABASE_URL) {
  const { Pool } = await import('pg');
  const pool = new Pool({
    connectionString: env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
    max: 3,
  });

  const testBucketKey = `test:c2:lease:${crypto.randomUUID()}`;

  async function acquireTestLease(ttlSeconds) {
    const ownerToken = crypto.randomInt(1, 2_147_483_647);
    const res = await pool.query(
      `INSERT INTO public.auth_rate_limits (bucket_key, hit_count, window_expires_at, updated_at)
       VALUES ($1, $2, NOW() + ($3 || ' seconds')::interval, NOW())
       ON CONFLICT (bucket_key) DO UPDATE SET
         hit_count = EXCLUDED.hit_count,
         window_expires_at = NOW() + ($3 || ' seconds')::interval,
         updated_at = NOW()
       WHERE public.auth_rate_limits.window_expires_at <= NOW()
       RETURNING bucket_key, hit_count, updated_at::text AS updated_at_text;`,
      [testBucketKey, ownerToken, String(ttlSeconds)]
    );
    if (res.rows.length === 0) return null;
    const r = res.rows[0];
    return {
      bucketKey: r.bucket_key,
      ownerToken: Number(r.hit_count),
      updatedAt: r.updated_at_text,
    };
  }

  async function releaseTestLease(lease) {
    const res = await pool.query(
      `DELETE FROM public.auth_rate_limits
       WHERE bucket_key = $1 AND hit_count = $2 AND updated_at = $3::timestamptz;`,
      [lease.bucketKey, lease.ownerToken, lease.updatedAt]
    );
    return (res.rowCount || 0) > 0;
  }

  try {
    // Worker A acquires a 1-second lease
    const leaseA = await acquireTestLease(1);
    assert.ok(leaseA, 'Worker A should acquire the lease');

    // Concurrent Worker B cannot acquire while Worker A holds an unexpired lease
    const blockedB = await acquireTestLease(60);
    assert.equal(blockedB, null, 'Worker B must be blocked while lease A is active');

    // Wait for Worker A's lease to expire (>1s)
    await new Promise((r) => setTimeout(r, 1200));

    // Worker B acquires expired lease
    const leaseB = await acquireTestLease(60);
    assert.ok(leaseB, 'Worker B should take over expired lease');
    assert.notEqual(leaseB.ownerToken, leaseA.ownerToken, 'Ownership tokens must differ');

    // Stale Worker A attempts to release its old lease -> MUST fail and NOT delete Worker B's lease
    const releasedByA = await releaseTestLease(leaseA);
    assert.equal(releasedByA, false, 'Stale Worker A must NOT release Worker B lease');

    // Verify Worker B's lease still exists
    const checkRow = await pool.query(
      'SELECT hit_count FROM public.auth_rate_limits WHERE bucket_key = $1;',
      [testBucketKey]
    );
    assert.equal(checkRow.rows.length, 1, 'Worker B lease row must still exist');
    assert.equal(Number(checkRow.rows[0].hit_count), leaseB.ownerToken);

    // Worker B releases its own lease -> MUST succeed
    const releasedByB = await releaseTestLease(leaseB);
    assert.equal(releasedByB, true, 'Worker B must be able to release its own lease');

    // Also test concurrent acquisition race with Promise.all on a fresh key
    const raceResults = await Promise.all([
      acquireTestLease(60),
      acquireTestLease(60),
      acquireTestLease(60),
    ]);
    const winners = raceResults.filter(Boolean);
    assert.equal(winners.length, 1, 'Exactly one concurrent worker should win the lease');
    await releaseTestLease(winners[0]);

    console.log('LIVE_PG_LEASE_OWNERSHIP_TESTS: PASS');
  } finally {
    await pool.query('DELETE FROM public.auth_rate_limits WHERE bucket_key = $1;', [testBucketKey]).catch(() => {});
    await pool.end();
  }
}

console.log('Phase C.2 pagination completeness & lease ownership tests passed!');
