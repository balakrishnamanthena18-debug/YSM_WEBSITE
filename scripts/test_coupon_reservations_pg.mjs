/**
 * Disposable Local PostgreSQL Concurrency Test Suite for Coupon Reservations
 * Spins up an isolated local PostgreSQL instance (never touches prod/staging/.env).
 * Tests actual multi-connection transactions, FOR UPDATE row locks, SAVEPOINTs,
 * late-capture conflict recovery, and exactly-once refund restoration.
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
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ysm_pg_coupon_'));
const port = 55439;
const dbUrl = `postgres://${os.userInfo().username}@127.0.0.1:${port}/postgres`;

function loadTs(relPath) {
  const src = fs.readFileSync(path.join(root, relPath), 'utf8');
  const out = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', out)(require, mod, mod.exports);
  return mod.exports;
}

const svc = loadTs('src/lib/payments/coupon-reservations.ts');

async function withTx(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

let started = false;
let pool;

try {
  const pgEnv = { ...process.env, LC_ALL: 'C', LANG: 'C' };
  execFileSync('initdb', ['-D', dataDir, '-A', 'trust', '--no-sync', '--locale=C', '--encoding=UTF8'], { stdio: 'pipe', env: pgEnv });
  try {
    execFileSync(
      'pg_ctl',
      ['-D', dataDir, '-o', `-p ${port} -k /tmp -h 127.0.0.1`, '-l', path.join(dataDir, 'pg.log'), 'start'],
      { stdio: 'pipe', env: pgEnv }
    );
  } catch (startErr) {
    const logPath = path.join(dataDir, 'pg.log');
    if (fs.existsSync(logPath)) console.error('PG_LOG:\n' + fs.readFileSync(logPath, 'utf8'));
    throw startErr;
  }
  started = true;

  pool = new Pool({ connectionString: dbUrl, max: 10 });

  // Create minimal base tables matching production schema + anon/authenticated roles
  await pool.query(`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated; END IF;
    END $$;

    CREATE TABLE public.users (id TEXT PRIMARY KEY, email TEXT NOT NULL);
    CREATE TABLE public.orders (
      id TEXT PRIMARY KEY,
      order_number TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES public.users(id),
      coupon_code TEXT NULL,
      status TEXT NOT NULL DEFAULT 'pending'
    );
    CREATE TABLE public.refunds (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES public.orders(id),
      amount NUMERIC(10,2) NOT NULL
    );
    CREATE TABLE public.coupons (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      discount_type TEXT NOT NULL DEFAULT 'flat',
      discount_value NUMERIC(10,2) NOT NULL DEFAULT 500,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      expires_at TIMESTAMPTZ NULL,
      usage_count INTEGER NOT NULL DEFAULT 0,
      max_uses INTEGER NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  // Apply actual migration TWICE to confirm idempotency
  const migrationSql = fs.readFileSync(
    path.join(root, 'supabase/migrations/20261230000000_coupon_reservations.sql'),
    'utf8'
  );
  await pool.query(migrationSql);
  await pool.query(migrationSql);
  console.log('PASS: Migration applied twice idempotently on real PostgreSQL.');

  // Verify RLS enabled on both new tables
  const rlsCheck = await pool.query(`
    SELECT relname, relrowsecurity FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND relname IN ('coupon_reservations', 'payment_reconciliation_exceptions')
    ORDER BY relname
  `);
  assert.deepEqual(rlsCheck.rows, [
    { relname: 'coupon_reservations', relrowsecurity: true },
    { relname: 'payment_reconciliation_exceptions', relrowsecurity: true },
  ]);
  console.log('PASS: RLS enabled on coupon_reservations & payment_reconciliation_exceptions.');

  // Seed users, orders, coupons
  await pool.query(`
    INSERT INTO public.users (id, email) VALUES
      ('u1', 'u1@test.local'), ('u2', 'u2@test.local'), ('u3', 'u3@test.local');
    INSERT INTO public.coupons (id, code, usage_count, max_uses, max_uses_per_user, reservation_ttl_minutes)
    VALUES
      ('c_one', 'LASTSLOT', 0, 1, NULL, 20),
      ('c_user', 'PERUSER1', 0, 5, 1, 20);
    INSERT INTO public.orders (id, order_number, user_id, coupon_code) VALUES
      ('o1', 'ORD-1', 'u1', 'LASTSLOT'),
      ('o2', 'ORD-2', 'u2', 'LASTSLOT'),
      ('o3', 'ORD-3', 'u1', 'PERUSER1'),
      ('o4', 'ORD-4', 'u1', 'PERUSER1'),
      ('o_late', 'ORD-LATE', 'u3', 'LASTSLOT'),
      ('o_rel', 'ORD-REL', 'u3', 'LASTSLOT'),
      ('o_rb', 'ORD-RB', 'u3', 'PERUSER1');
  `);

  // SCENARIO 1: Two different students competing concurrently for final global slot
  const [s1A, s1B] = await Promise.allSettled([
    withTx(pool, (c) => svc.reserveCouponForOrder(c, { couponCode: 'LASTSLOT', orderId: 'o1', userId: 'u1', discountAmount: 500 })),
    withTx(pool, (c) => svc.reserveCouponForOrder(c, { couponCode: 'LASTSLOT', orderId: 'o2', userId: 'u2', discountAmount: 500 })),
  ]);
  assert.equal([s1A, s1B].filter((r) => r.status === 'fulfilled').length, 1, 'Exactly 1 student must win final slot');
  assert.equal([s1A, s1B].filter((r) => r.status === 'rejected').length, 1, 'Exactly 1 student must be rejected');
  const winOrderId = s1A.status === 'fulfilled' ? 'o1' : 'o2';
  console.log('PASS [1]: Two students competing for final slot -> 1 reserved, 1 rejected.');

  // SCENARIO 2: Same student submitting two concurrent checkout attempts (max_uses_per_user=1)
  const [s2A, s2B] = await Promise.allSettled([
    withTx(pool, (c) => svc.reserveCouponForOrder(c, { couponCode: 'PERUSER1', orderId: 'o3', userId: 'u1', discountAmount: 500 })),
    withTx(pool, (c) => svc.reserveCouponForOrder(c, { couponCode: 'PERUSER1', orderId: 'o4', userId: 'u1', discountAmount: 500 })),
  ]);
  assert.equal([s2A, s2B].filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal([s2A, s2B].filter((r) => r.status === 'rejected').length, 1);
  console.log('PASS [2]: Same student concurrent attempts -> 1 reserved, 1 rejected by per-user limit.');

  // SCENARIO 3 & 4: Simultaneous payment captures on same winning order
  const [capA, capB] = await Promise.all([
    withTx(pool, (c) => svc.consumeCouponReservationOnCapture(c, { orderId: winOrderId, couponCode: 'LASTSLOT', razorpayOrderId: 'rzp_1', razorpayPaymentId: 'pay_1' })),
    withTx(pool, (c) => svc.consumeCouponReservationOnCapture(c, { orderId: winOrderId, couponCode: 'LASTSLOT', razorpayOrderId: 'rzp_1', razorpayPaymentId: 'pay_1' })),
  ]);
  const capStatuses = [capA.status, capB.status].sort();
  assert.deepEqual(capStatuses, ['already_consumed', 'consumed']);
  const cOneAfterCap = await pool.query('SELECT usage_count FROM public.coupons WHERE id = $1', ['c_one']);
  assert.equal(cOneAfterCap.rows[0].usage_count, 1);
  console.log('PASS [3/4]: Simultaneous/duplicate captures -> 1 consumed, 1 already_consumed, usage_count=1.');

  // SCENARIO 7: Expired reservation + late capture when capacity exhausted -> conflict_captured + exception row
  await pool.query(`
    INSERT INTO public.coupon_reservations (id, coupon_id, order_id, user_id, coupon_code, discount_amount, status, expires_at)
    VALUES ('cres_late', 'c_one', 'o_late', 'u3', 'LASTSLOT', 500, 'expired', NOW() - interval '10 minutes')
  `);
  const lateCap = await withTx(pool, (c) =>
    svc.consumeCouponReservationOnCapture(c, { orderId: 'o_late', couponCode: 'LASTSLOT', razorpayOrderId: 'rzp_late', razorpayPaymentId: 'pay_late' })
  );
  assert.equal(lateCap.status, 'conflict_captured');
  const excCheck = await pool.query(`SELECT status, exception_type FROM public.payment_reconciliation_exceptions WHERE order_id = 'o_late'`);
  assert.equal(excCheck.rows.length, 1);
  assert.equal(excCheck.rows[0].exception_type, 'coupon_capacity_exhausted');
  console.log('PASS [7]: Expired reservation + exhausted capacity -> conflict_captured + durable exception persisted.');

  // SCENARIO 6: Partial refund does NOT restore; cumulative partial reaching full DOES restore
  await pool.query(`INSERT INTO public.refunds (id, order_id, amount) VALUES ('ref_p1', $1, 500), ('ref_p2', $1, 500)`, [winOrderId]);
  const partialRes = await withTx(pool, (c) =>
    svc.restoreCouponOnRefund(c, { orderId: winOrderId, couponCode: 'LASTSLOT', refundId: 'ref_p1', cumulativeRefundedAmount: 500, capturedPaymentAmount: 1000, isConfirmedFullRefund: false })
  );
  assert.equal(partialRes.restored, false);
  assert.equal((await pool.query('SELECT usage_count FROM public.coupons WHERE id = $1', ['c_one'])).rows[0].usage_count, 1);

  // SCENARIO 5: Two concurrent full/cumulative refund restorations -> strictly 1 restores!
  const [refA, refB] = await Promise.all([
    withTx(pool, (c) => svc.restoreCouponOnRefund(c, { orderId: winOrderId, couponCode: 'LASTSLOT', refundId: 'ref_p2', cumulativeRefundedAmount: 1000, capturedPaymentAmount: 1000, isConfirmedFullRefund: true })),
    withTx(pool, (c) => svc.restoreCouponOnRefund(c, { orderId: winOrderId, couponCode: 'LASTSLOT', refundId: 'ref_p2', cumulativeRefundedAmount: 1000, capturedPaymentAmount: 1000, isConfirmedFullRefund: true })),
  ]);
  assert.equal([refA, refB].filter((r) => r.restored).length, 1);
  assert.equal((await pool.query('SELECT usage_count FROM public.coupons WHERE id = $1', ['c_one'])).rows[0].usage_count, 0);
  console.log('PASS [5/6]: Partial no-restore, cumulative full & concurrent refunds -> exactly 1 restoration, usage_count=0.');

  // SCENARIO 8: Gateway failure releases reservation
  await withTx(pool, (c) => svc.reserveCouponForOrder(c, { couponCode: 'LASTSLOT', orderId: 'o_rel', userId: 'u3', discountAmount: 500 }));
  assert.equal(await withTx(pool, (c) => svc.releaseCouponReservation(c, 'o_rel', 'gateway_failed')), true);
  assert.equal((await pool.query(`SELECT status FROM public.coupon_reservations WHERE order_id = 'o_rel'`)).rows[0].status, 'released');
  console.log('PASS [8]: Gateway failure released reservation cleanly.');

  // SCENARIO 9: Transaction rollback leaves no orphaned reservation
  await assert.rejects(() =>
    withTx(pool, async (c) => {
      await svc.reserveCouponForOrder(c, { couponCode: 'LASTSLOT', orderId: 'o_rb', userId: 'u3', discountAmount: 500 });
      throw new Error('simulated_db_failure');
    })
  );
  assert.equal((await pool.query(`SELECT COUNT(*)::int AS cnt FROM public.coupon_reservations WHERE order_id = 'o_rb'`)).rows[0].cnt, 0);
  console.log('PASS [9]: Transaction rollback left zero orphaned reservation.');

  // SCENARIO 10: Expiry sweep expires only stale reserved rows
  await pool.query(`
    INSERT INTO public.coupon_reservations (id, coupon_id, order_id, user_id, coupon_code, discount_amount, status, expires_at)
    VALUES ('cres_stale', 'c_one', 'o_rb', 'u3', 'LASTSLOT', 500, 'reserved', NOW() - interval '1 minute')
  `);
  const expiredCount = await svc.expireStaleCouponReservations(pool, 100);
  assert.equal(expiredCount, 1);
  console.log('PASS [10]: Expiry sweep transitioned stale reservation to expired.');

  console.log('\nALL REAL DISPOSABLE POSTGRESQL CONCURRENCY TESTS PASSED (10/10)!');
} finally {
  if (pool) await pool.end().catch(() => {});
  if (started) {
    try { execFileSync('pg_ctl', ['-D', dataDir, '-m', 'fast', 'stop'], { stdio: 'pipe' }); } catch {}
  }
  fs.rmSync(dataDir, { recursive: true, force: true });
}
