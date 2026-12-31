import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import ts from 'typescript';

const { Pool } = pg;
const ROOT = process.cwd();

registerHooks({
  resolve(specifier, context, nextResolve) {
    let target = specifier;
    if (target.startsWith('@/')) {
      target = path.join(ROOT, 'src', target.slice(2));
    } else if (
      (target.startsWith('./') || target.startsWith('../')) &&
      context.parentURL?.startsWith('file://')
    ) {
      const parentDir = path.dirname(new URL(context.parentURL).pathname);
      target = path.resolve(parentDir, target);
    } else {
      return nextResolve(specifier, context);
    }
    for (const candidate of [target, `${target}.ts`, `${target}.tsx`, path.join(target, 'index.ts')]) {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return { url: pathToFileURL(candidate).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.startsWith('file://') && url.endsWith('.ts')) {
      const filePath = new URL(url).pathname;
      const source = fs.readFileSync(filePath, 'utf8');
      const transpiled = ts.transpileModule(source, {
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          moduleResolution: ts.ModuleResolutionKind.Bundler,
          esModuleInterop: true,
        },
        fileName: filePath,
      });
      return { format: 'module', source: transpiled.outputText, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

async function main() {
  const dbUrl = process.env.LOCAL_TEST_DATABASE_URL;
  if (!dbUrl) throw new Error('LOCAL_TEST_DATABASE_URL is required.');

  const parsed = new URL(dbUrl);
  if (!['127.0.0.1', 'localhost', '::1'].includes(parsed.hostname)) {
    throw new Error(`SAFETY ABORT: Refusing non-local PostgreSQL host ${parsed.hostname}`);
  }

  process.env.DATABASE_URL = dbUrl;
  process.env.APP_URL = 'https://www.ysminfotech.com';

  const pool = new Pool({ connectionString: dbUrl });
  const outbox = await import(new URL('../src/lib/email/outbox.ts', import.meta.url).href);

  try {
    // Apply minimal auth stubs and real email_outbox migration
    await pool.query(`
      CREATE SCHEMA IF NOT EXISTS auth;
      DO $$ BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon; END IF;
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated; END IF;
      END $$;
    `);
    await pool.query(
      fs.readFileSync(path.join(process.cwd(), 'supabase/migrations/20261228000000_email_outbox.sql'), 'utf8')
    );

    const orderId = 'ord_test_email_001';
    let sentCalls = 0;

    // 1. Successful payment queues & sends via mocked SMTP -> exactly 1 row, status = sent
    const res1 = await outbox.queueAndDispatchPaymentConfirmationEmail({
      orderId,
      orderNumber: 'YSM-ORD-2026-999001',
      toEmail: 'student@example.test',
      recipientName: 'Test Student',
      amountInr: 1,
      courseTitles: ['SQL'],
      sender: async (msg) => {
        sentCalls += 1;
        assert.equal(msg.category, 'payment_confirmation');
        assert.equal(msg.toEmail, 'student@example.test');
        assert.ok(msg.html.includes('YSM-ORD-2026-999001'));
        return { sent: true, configured: true };
      },
    });
    assert.equal(res1.queued, true);
    assert.equal(res1.sent, true);
    assert.equal(sentCalls, 1);

    // 2. Duplicate webhook / verification call for same order -> no duplicate row, no duplicate send
    const res2 = await outbox.queueAndDispatchPaymentConfirmationEmail({
      orderId,
      orderNumber: 'YSM-ORD-2026-999001',
      toEmail: 'student@example.test',
      recipientName: 'Test Student',
      amountInr: 1,
      courseTitles: ['SQL'],
      sender: async () => {
        sentCalls += 1;
        return { sent: true, configured: true };
      },
    });
    assert.equal(res2.queued, false);
    assert.equal(res2.alreadyExists, true);
    assert.equal(sentCalls, 1);

    // 3. Admin order timeline query matches the outbox row
    const timelineRes = await pool.query(
      `SELECT id, event_key, category, status, attempts, created_at, sent_at
       FROM public.email_outbox
       WHERE category = 'payment_confirmation'
         AND EXISTS (
           SELECT 1 FROM unnest($1::text[]) AS oid
           WHERE event_key LIKE '%' || oid || '%'
         )`,
      [[orderId]]
    );
    assert.equal(timelineRes.rows.length, 1);
    assert.equal(timelineRes.rows[0].status, 'sent');
    assert.ok(timelineRes.rows[0].sent_at);

    // 4. Temporary SMTP failure retains row as pending with retry scheduled
    const retryOrderId = 'ord_test_email_retry';
    const retryRes = await outbox.queueAndDispatchPaymentConfirmationEmail({
      orderId: retryOrderId,
      orderNumber: 'YSM-ORD-2026-999002',
      toEmail: 'retry@example.test',
      recipientName: 'Retry Student',
      amountInr: 999,
      courseTitles: ['Power BI'],
      sender: async () => ({ sent: false, configured: true, errorCode: 'ETIMEDOUT' }),
    });
    assert.equal(retryRes.queued, true);
    assert.equal(retryRes.sent, false);
    const retryRow = (
      await pool.query(`SELECT status, attempts, last_error, sent_at FROM public.email_outbox WHERE event_key = $1`, [
        `pay_confirm_${retryOrderId}`,
      ])
    ).rows[0];
    assert.equal(retryRow.status, 'pending');
    assert.equal(retryRow.attempts, 1);
    assert.equal(retryRow.last_error, 'ETIMEDOUT');
    assert.equal(retryRow.sent_at, null);

    // 5. Permanent SMTP failure marks row as failed with error code
    const failOrderId = 'ord_test_email_permfail';
    const failRes = await outbox.queueAndDispatchPaymentConfirmationEmail({
      orderId: failOrderId,
      orderNumber: 'YSM-ORD-2026-999003',
      toEmail: 'fail@example.test',
      recipientName: 'Fail Student',
      amountInr: 3999,
      courseTitles: ['AI/ML'],
      sender: async () => ({ sent: false, configured: true, errorCode: 'EAUTH' }),
    });
    assert.equal(failRes.queued, true);
    assert.equal(failRes.sent, false);
    const failRow = (
      await pool.query(`SELECT status, last_error, sent_at FROM public.email_outbox WHERE event_key = $1`, [
        `pay_confirm_${failOrderId}`,
      ])
    ).rows[0];
    assert.equal(failRow.status, 'failed');
    assert.equal(failRow.last_error, 'EAUTH');
    assert.equal(failRow.sent_at, null);

    // 6. Both checkout action and webhook route wire into queueAndDispatchPaymentConfirmationEmail
    const checkoutSrc = fs.readFileSync(path.join(process.cwd(), 'src/app/actions/checkout.ts'), 'utf8');
    const webhookSrc = fs.readFileSync(path.join(process.cwd(), 'src/app/api/webhooks/razorpay/route.ts'), 'utf8');
    assert.match(checkoutSrc, /await queueAndDispatchPaymentConfirmationEmail\(/);
    assert.doesNotMatch(checkoutSrc, /sendPaymentConfirmationEmail\(/);
    assert.match(webhookSrc, /await queueAndDispatchPaymentConfirmationEmail\(/);
    assert.doesNotMatch(webhookSrc, /sendPaymentConfirmationEmail\(/);

    console.log('ALL PAYMENT CONFIRMATION EMAIL OUTBOX TESTS PASSED (6/6).');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('PAYMENT CONFIRMATION EMAIL TEST FAILED:', err);
  process.exit(1);
});
