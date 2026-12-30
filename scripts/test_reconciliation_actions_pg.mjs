/**
 * Direct Integration Tests for src/app/actions/payment-reconciliation.ts
 * Runs against a disposable local PostgreSQL 18 instance with mocked session/cache/refundOrder.
 * Covers all 10 Phase 6.3 security & regression requirements.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { Pool } = require('pg');
const ts = require('typescript');

const root = process.cwd();
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ysm_pg_recon_'));
const port = 55441;
const dbUrl = `postgres://${os.userInfo().username}@127.0.0.1:${port}/postgres`;
const pgEnv = { ...process.env, LC_ALL: 'C', LANG: 'C' };

function loadActions(deps) {
  const src = fs.readFileSync(path.join(root, 'src/app/actions/payment-reconciliation.ts'), 'utf8');
  const out = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  const mod = { exports: {} };
  const req = (id) => (id in deps ? deps[id] : require(id));
  new Function('require', 'module', 'exports', out)(req, mod, mod.exports);
  return mod.exports;
}

let started = false;
let pool;

try {
  execFileSync('initdb', ['-D', dataDir, '-A', 'trust', '--no-sync', '--locale=C', '--encoding=UTF8'], {
    stdio: 'pipe',
    env: pgEnv,
  });
  execFileSync(
    'pg_ctl',
    ['-D', dataDir, '-o', `-p ${port} -k /tmp -h 127.0.0.1`, '-l', path.join(dataDir, 'pg.log'), 'start'],
    { stdio: 'pipe', env: pgEnv }
  );
  started = true;

  pool = new Pool({ connectionString: dbUrl, max: 10 });

  const withTransaction = async (fn) => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const res = await fn(client);
      await client.query('COMMIT');
      return res;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  };

  await pool.query(`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'course_delivery_type') THEN
        CREATE TYPE course_delivery_type AS ENUM ('RECORDED_SELF_PACED', 'LIVE_INSTRUCTOR_LED');
      END IF;
    END $$;

    CREATE TABLE public.users (id TEXT PRIMARY KEY, email TEXT NOT NULL);
    CREATE TABLE public.coupons (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      usage_count INTEGER NOT NULL DEFAULT 0,
      max_uses INTEGER NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE public.orders (
      id TEXT PRIMARY KEY,
      order_number TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES public.users(id),
      course_id TEXT NOT NULL,
      delivery_type course_delivery_type NOT NULL DEFAULT 'RECORDED_SELF_PACED',
      coupon_code TEXT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE public.order_items (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES public.orders(id),
      course_id TEXT NOT NULL,
      delivery_type TEXT NOT NULL DEFAULT 'RECORDED_SELF_PACED'
    );
    CREATE TABLE public.payments (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES public.orders(id),
      status TEXT NOT NULL
    );
    CREATE TABLE public.refunds (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES public.orders(id),
      amount NUMERIC(10,2) NOT NULL
    );
    CREATE TABLE public.enrollments (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL REFERENCES public.users(id),
      course_id TEXT NOT NULL,
      delivery_type course_delivery_type NOT NULL DEFAULT 'RECORDED_SELF_PACED',
      source TEXT NOT NULL DEFAULT 'purchase',
      status TEXT NOT NULL DEFAULT 'active',
      completion_percentage INTEGER NOT NULL DEFAULT 0,
      UNIQUE (student_id, course_id)
    );
  `);

  const migrationSql = fs.readFileSync(
    path.join(root, 'supabase/migrations/20261230000000_coupon_reservations.sql'),
    'utf8'
  );
  await pool.query(migrationSql);

  let currentUser = { id: 'adm_1', role: 'admin' };
  let refundCalls = 0;

  const actions = loadActions({
    'next/cache': { revalidatePath: () => {} },
    '@/lib/auth/session': {
      requireRole: async (roles) => {
        if (!roles.includes(currentUser.role)) {
          throw new Error('FORBIDDEN_ROLE');
        }
        return currentUser;
      },
    },
    '@/lib/db/postgres': { getPool: () => pool, withTransaction },
    '@/lib/db': {
      logAuditAction: () => {},
      refundOrder: async (orderId) => {
        refundCalls += 1;
        await pool.query(`UPDATE public.orders SET status = 'refunded' WHERE id = $1`, [orderId]);
      },
    },
  });

  // Seed test fixtures
  await pool.query(`
    INSERT INTO public.users (id, email) VALUES ('u1', 'u1@local'), ('adm_1', 'adm@local');
    INSERT INTO public.coupons (id, code, usage_count, max_uses) VALUES ('c1', 'CAP1', 1, 1);
    INSERT INTO public.orders (id, order_number, user_id, course_id, coupon_code, status) VALUES
      ('o_ref', 'ORD-REF', 'u1', 'crs_a', NULL, 'refunded'),
      ('o_can', 'ORD-CAN', 'u1', 'crs_a', NULL, 'cancelled'),
      ('o_multi', 'ORD-MULTI', 'u1', 'crs_a', 'CAP1', 'pending'),
      ('o_r1', 'ORD-R1', 'u1', 'crs_b', NULL, 'pending'),
      ('o_r2', 'ORD-R2', 'u1', 'crs_b', NULL, 'refunded');
    INSERT INTO public.order_items (id, order_id, course_id, delivery_type) VALUES
      ('oi1', 'o_multi', 'crs_a', 'RECORDED_SELF_PACED'),
      ('oi2', 'o_multi', 'crs_b', 'LIVE_INSTRUCTOR_LED');
    INSERT INTO public.enrollments (id, student_id, course_id, status, completion_percentage) VALUES
      ('enr_prev', 'u1', 'crs_a', 'suspended', 75);
    INSERT INTO public.payments (id, order_id, status) VALUES
      ('p_ref', 'o_ref', 'captured'),
      ('p_can', 'o_can', 'captured'),
      ('p_multi', 'o_multi', 'captured'),
      ('p_r1', 'o_r1', 'captured'),
      ('p_r2', 'o_r2', 'captured');
    INSERT INTO public.coupon_reservations (id, coupon_id, order_id, user_id, coupon_code, discount_amount, status, expires_at) VALUES
      ('cr_multi', 'c1', 'o_multi', 'u1', 'CAP1', 500, 'conflict_captured', NOW() - interval '5 minutes');
    INSERT INTO public.payment_reconciliation_exceptions (id, order_id, exception_type, status, details) VALUES
      ('ex_ref', 'o_ref', 'coupon_capacity_exhausted', 'open', 'test'),
      ('ex_can', 'o_can', 'coupon_capacity_exhausted', 'open', 'test'),
      ('ex_multi', 'o_multi', 'coupon_capacity_exhausted', 'open', 'test'),
      ('ex_r1', 'o_r1', 'coupon_capacity_exhausted', 'open', 'test'),
      ('ex_r2', 'o_r2', 'coupon_capacity_exhausted', 'open', 'test');
  `);

  // 1. Non-admin users rejected from all 3 actions
  currentUser = { id: 'u1', role: 'student' };
  await assert.rejects(() => actions.approveExceptionFulfillmentAction('ex_multi', 'x'), /FORBIDDEN_ROLE/);
  await assert.rejects(() => actions.initiateExceptionRefundAction('ex_r1', 'x'), /FORBIDDEN_ROLE/);
  await assert.rejects(() => actions.updateCouponPolicyAction('c1', { maxUses: 2, maxUsesPerUser: 1, reservationTtlMinutes: 20, restoreOnFullRefund: true, restoreOnPartialRefund: false }), /FORBIDDEN_ROLE/);
  currentUser = { id: 'adm_1', role: 'admin' };
  console.log('PASS [1]: Non-admin rejected from all 3 server actions.');

  // 2. Invalid IDs rejected
  assert.equal((await actions.approveExceptionFulfillmentAction('   ', 'x')).success, false);
  assert.equal((await actions.approveExceptionFulfillmentAction('missing_id', 'x')).success, false);
  assert.equal((await actions.initiateExceptionRefundAction('missing_id', 'x')).success, false);
  assert.equal((await actions.updateCouponPolicyAction('missing_c', { maxUses: 2, maxUsesPerUser: 1, reservationTtlMinutes: 20, restoreOnFullRefund: true, restoreOnPartialRefund: false })).success, false);
  console.log('PASS [2]: Invalid and missing IDs rejected safely.');

  // 3 & 4. Refunded & cancelled orders rejected before enrollment activation
  const refBlock = await actions.approveExceptionFulfillmentAction('ex_ref', 'try');
  assert.equal(refBlock.success, false);
  assert.match(refBlock.message, /refunded/);
  const canBlock = await actions.approveExceptionFulfillmentAction('ex_can', 'try');
  assert.equal(canBlock.success, false);
  assert.match(canBlock.message, /cancelled/);
  console.log('PASS [3/4]: Refunded & cancelled orders blocked from fulfillment.');

  // 5, 6, 7, 8. Concurrent multi-course fulfillment preserves progress (75%) & increments coupon once with override flag
  const [f1, f2] = await Promise.all([
    actions.approveExceptionFulfillmentAction('ex_multi', 'approved'),
    actions.approveExceptionFulfillmentAction('ex_multi', 'approved'),
  ]);
  assert.equal(f1.success, true);
  assert.equal(f2.success, true);

  const enrs = await pool.query(`SELECT course_id, status, completion_percentage FROM public.enrollments WHERE student_id = 'u1' ORDER BY course_id`);
  assert.equal(enrs.rows.length, 2, 'Both courses in order_items must be enrolled once');
  assert.deepEqual(enrs.rows[0], { course_id: 'crs_a', status: 'active', completion_percentage: 75 });
  assert.deepEqual(enrs.rows[1], { course_id: 'crs_b', status: 'active', completion_percentage: 0 });

  const coup = await pool.query(`SELECT usage_count FROM public.coupons WHERE id = 'c1'`);
  assert.equal(coup.rows[0].usage_count, 2, 'usage_count must increment exactly once under concurrent approval');
  const cres = await pool.query(`SELECT status, resolution_note FROM public.coupon_reservations WHERE id = 'cr_multi'`);
  assert.equal(cres.rows[0].status, 'consumed');
  assert.match(cres.rows[0].resolution_note, /ADMIN_OVERRIDE_EXCEEDED_CAP/);
  console.log('PASS [5/6/7/8]: Multi-course fulfillment, progress=75% preserved, idempotent concurrency, usage_count incremented once with override marker.');

  // 9. Refund retry does not initiate duplicate refund
  const rf1 = await actions.initiateExceptionRefundAction('ex_r1', 'conflict refund');
  const rf2 = await actions.initiateExceptionRefundAction('ex_r1', 'conflict refund retry');
  assert.equal(rf1.success, true);
  assert.equal(rf2.success, true);
  assert.equal(refundCalls, 1, 'refundOrder must be called strictly once');
  console.log('PASS [9]: Refund retry did not call refundOrder twice.');

  // 10. Pre-existing committed refund reconciles exception without calling refundOrder
  const rfExisting = await actions.initiateExceptionRefundAction('ex_r2', 'reconcile');
  assert.equal(rfExisting.success, true);
  assert.equal(refundCalls, 1, 'Must NOT call refundOrder for already-refunded order');
  const exR2 = await pool.query(`SELECT status, resolution_note FROM public.payment_reconciliation_exceptions WHERE id = 'ex_r2'`);
  assert.equal(exR2.rows[0].status, 'refund_approved');
  assert.match(exR2.rows[0].resolution_note, /RECONCILED_EXISTING_REFUND/);
  console.log('PASS [10]: Already-refunded order reconciled cleanly without duplicate refund.');

  // 11. Coupon policy validation
  assert.equal((await actions.updateCouponPolicyAction('c1', { maxUses: 0, maxUsesPerUser: 1, reservationTtlMinutes: 20, restoreOnFullRefund: true, restoreOnPartialRefund: false })).success, false);
  assert.equal((await actions.updateCouponPolicyAction('c1', { maxUses: 10, maxUsesPerUser: 1, reservationTtlMinutes: 3, restoreOnFullRefund: true, restoreOnPartialRefund: false })).success, false);
  assert.equal((await actions.updateCouponPolicyAction('c1', { maxUses: 10, maxUsesPerUser: 1, reservationTtlMinutes: 90, restoreOnFullRefund: true, restoreOnPartialRefund: false })).success, false);
  assert.equal((await actions.updateCouponPolicyAction('c1', { maxUses: 10, maxUsesPerUser: 2, reservationTtlMinutes: 25, restoreOnFullRefund: true, restoreOnPartialRefund: false })).success, true);
  console.log('PASS [11]: Coupon policy validation & update passed.');

  console.log('\nALL DIRECT SERVER ACTION INTEGRATION TESTS PASSED (11/11)!');
} finally {
  if (pool) await pool.end().catch(() => {});
  if (started) {
    try { execFileSync('pg_ctl', ['-D', dataDir, '-m', 'fast', 'stop'], { stdio: 'pipe' }); } catch {}
  }
  fs.rmSync(dataDir, { recursive: true, force: true });
}
