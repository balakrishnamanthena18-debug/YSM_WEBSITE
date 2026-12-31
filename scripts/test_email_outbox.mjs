import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Pool } from 'pg';
import ts from 'typescript';

const ROOT = process.cwd();

// Register @/ alias and TypeScript transpilation for direct execution of src/*.ts modules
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

    for (const candidate of [
      target,
      `${target}.ts`,
      `${target}.tsx`,
      path.join(target, 'index.ts'),
    ]) {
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
      return {
        format: 'module',
        source: transpiled.outputText,
        shortCircuit: true,
      };
    }
    return nextLoad(url, context);
  },
});

async function runDirectOutboxIntegrationTests() {
  const dbUrl = process.env.LOCAL_TEST_DATABASE_URL;
  if (!dbUrl) throw new Error('LOCAL_TEST_DATABASE_URL is required');
  const parsed = new URL(dbUrl);
  assert.ok(['127.0.0.1', 'localhost', '::1'].includes(parsed.hostname));

  // Point pg pool strictly to disposable local test DB
  process.env.DATABASE_URL = dbUrl;
  process.env.APP_URL = 'https://lms.example.test';

  const pool = new Pool({ connectionString: dbUrl });
  try {
    await pool.query(`
      DROP SCHEMA IF EXISTS public CASCADE;
      CREATE SCHEMA public;
      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS TEXT LANGUAGE SQL STABLE AS $$ SELECT NULL::TEXT $$;
      CREATE OR REPLACE FUNCTION auth.role() RETURNS TEXT LANGUAGE SQL STABLE AS $$ SELECT 'service_role'::TEXT $$;
    `);

    const migrations = [
      'supabase/migrations/20261127000000_ysm_lms_production_schema.sql',
      'supabase/migrations/20261219000000_password_reset_tokens.sql',
      'supabase/migrations/20261219000001_password_recovery_hardening.sql',
      'supabase/migrations/20261226000000_single_session_and_mfa.sql',
      'supabase/migrations/20261226000001_dual_mfa_settings_and_email_otp.sql',
      'supabase/migrations/20261226000002_add_missing_approved_courses.sql',
      'supabase/migrations/20261228000000_email_outbox.sql',
    ];
    for (const m of migrations) {
      await pool.query(fs.readFileSync(path.join(ROOT, m), 'utf8'));
    }

    const { enqueueEmailOutboxEvent, processEmailOutboxBatch } = await import(
      '../src/lib/email/outbox.ts'
    );
    const { activateStudentAccountWithToken, validateStudentActivationToken } = await import(
      '../src/lib/auth/student-activation.ts'
    );
    const { formatEnrollmentOutcomeMessage, formatResendActivationMessage } = await import(
      '../src/lib/admin/enrollment-feedback.ts'
    );
    const { getAppBaseUrl } = await import('../src/lib/email/mailer.ts');

    // 0a. Verify getAppBaseUrl validates each candidate in production without short-circuiting on localhost
    const savedEnv = {
      NODE_ENV: process.env.NODE_ENV,
      APP_URL: process.env.APP_URL,
      VERCEL_ENV: process.env.VERCEL_ENV,
      NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
      VERCEL_PROJECT_PRODUCTION_URL: process.env.VERCEL_PROJECT_PRODUCTION_URL,
      VERCEL_URL: process.env.VERCEL_URL,
    };
    try {
      process.env.NODE_ENV = 'production';
      process.env.VERCEL_ENV = 'production';
      process.env.APP_URL = 'http://localhost:3000';
      process.env.NEXT_PUBLIC_APP_URL = 'http://localhost:3000';
      process.env.VERCEL_PROJECT_PRODUCTION_URL = 'ysmdemo.vercel.app';
      process.env.VERCEL_URL = 'ysmdemo-preview.vercel.app';
      assert.equal(getAppBaseUrl(), 'https://www.ysminfotech.com');

      process.env.APP_URL = 'not-a-url';
      process.env.NEXT_PUBLIC_APP_URL = 'https://ysmdemo.vercel.app/';
      assert.equal(getAppBaseUrl(), 'https://www.ysminfotech.com');

      // IPv6 loopback [::1] rejected in production -> never falls back to ysmdemo.vercel.app
      process.env.APP_URL = 'https://[::1]:3000';
      process.env.NEXT_PUBLIC_APP_URL = 'http://localhost:3000';
      process.env.VERCEL_PROJECT_PRODUCTION_URL = 'ysmdemo.vercel.app';
      process.env.VERCEL_URL = 'ysmdemo-preview.vercel.app';
      assert.equal(getAppBaseUrl(), 'https://www.ysminfotech.com');

      // Valid APP_URL takes priority over NEXT_PUBLIC_APP_URL
      process.env.APP_URL = 'https://www.ysminfotech.com/';
      process.env.NEXT_PUBLIC_APP_URL = 'https://portal.ysminfotech.com/';
      assert.equal(getAppBaseUrl(), 'https://www.ysminfotech.com');

      // Preview deployment retains VERCEL_URL fallback
      process.env.VERCEL_ENV = 'preview';
      process.env.APP_URL = 'http://localhost:3000';
      process.env.NEXT_PUBLIC_APP_URL = 'https://[::1]:3000';
      delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
      process.env.VERCEL_URL = 'ysmdemo-preview.vercel.app';
      assert.equal(getAppBaseUrl(), 'https://ysmdemo-preview.vercel.app');

      process.env.APP_URL = 'http://localhost:3000';
      process.env.NEXT_PUBLIC_APP_URL = 'http://localhost:3000';
      delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
      delete process.env.VERCEL_URL;
      assert.equal(getAppBaseUrl(), null);
    } finally {
      for (const [k, v] of Object.entries(savedEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }

    // 0. Verify enrollment feedback messages never claim "sent" or "dispatched" when queued/failed
    assert.equal(
      formatEnrollmentOutcomeMessage({ emailStatus: 'queued' }),
      'Course access granted successfully. Email notification queued.'
    );
    assert.equal(
      formatEnrollmentOutcomeMessage({ emailStatus: 'enqueue_failed' }),
      'Course access granted successfully, but the email could not be queued. Please retry from Student Management.'
    );
    assert.equal(
      formatEnrollmentOutcomeMessage({ emailStatus: 'already_queued' }),
      'Course access granted successfully. An email notification is already queued.'
    );
    assert.equal(
      formatEnrollmentOutcomeMessage({ emailStatus: 'sent' }),
      'Course access granted successfully. Email notification sent.'
    );
    assert.ok(!formatEnrollmentOutcomeMessage({ emailStatus: 'queued' }).toLowerCase().includes('sent'));
    assert.ok(!formatEnrollmentOutcomeMessage({ emailStatus: 'queued' }).toLowerCase().includes('dispatched'));
    assert.ok(!formatResendActivationMessage({ emailStatus: 'queued' }).toLowerCase().includes('sent'));
    assert.equal(
      formatResendActivationMessage({ emailStatus: 'already_queued' }),
      'A confirmation email is already queued for delivery.'
    );

    // 1. Verify RLS is enabled and DB CHECK constraint rejects credential bodies
    const rlsRes = await pool.query(`
      SELECT relrowsecurity FROM pg_class WHERE oid = 'public.email_outbox'::regclass;
    `);
    assert.equal(rlsRes.rows[0]?.relrowsecurity, true);

    await assert.rejects(
      pool.query(
        `INSERT INTO public.email_outbox (id, event_key, category, template_key, to_email, subject, body_html)
         VALUES ('bad_inv', 'bad:1', 'welcome', 'student_invitation', 'a@example.test', 'Hi', '<p>token</p>');`
      ),
      /chk_email_outbox_credential_templates_no_body/
    );
    await assert.rejects(
      pool.query(
        `INSERT INTO public.email_outbox (id, event_key, category, template_key, to_email, subject, body_text)
         VALUES ('bad_conf', 'bad:2', 'welcome', 'student_email_confirmation', 'a@example.test', 'Hi', 'token');`
      ),
      /chk_email_outbox_credential_templates_no_body/
    );

    // Seed inactive students + active student
    await pool.query(`
      INSERT INTO public.users (id, email, password_hash, salt, name, role, is_active)
      VALUES
        ('usr_inv_1', 'inv1@example.test', 'h', 's', 'Invited One', 'student', FALSE),
        ('usr_inv_2', 'inv2@example.test', 'h', 's', 'Invited Two', 'student', FALSE),
        ('usr_inv_3', 'inv3@example.test', 'h', 's', 'Invited Three', 'student', FALSE),
        ('usr_inv_4', 'inv4@example.test', 'h', 's', 'Invited Four', 'student', FALSE),
        ('usr_act_1', 'act1@example.test', 'h', 's', 'Active Student', 'student', TRUE);
    `);

    // 2. Transient SMTP failure -> invalidates minted token -> retry mints new valid single-use token
    const enq1 = await enqueueEmailOutboxEvent({
      eventKey: 'invite:usr_inv_1:enr_1',
      category: 'welcome',
      templateKey: 'student_invitation',
      payload: { userId: 'usr_inv_1', recipientName: 'Invited One' },
      toEmail: 'inv1@example.test',
      subject: 'Welcome',
    });
    assert.equal(enq1.enqueued, true);

    const capturedTokens = [];
    const transientRes = await processEmailOutboxBatch('worker_transient', 5, {
      sender: async ({ text }) => {
        const match = text.match(/token=([^\s]+)/);
        if (match) capturedTokens.push(decodeURIComponent(match[1]));
        return { sent: false, configured: true, errorCode: 'ETIMEDOUT' };
      },
    });
    assert.deepEqual(transientRes, { claimed: 1, sent: 0, retried: 1, failed: 0 });
    assert.equal(capturedTokens.length, 1);

    // Previous token must be invalidated immediately
    const checkOld = await validateStudentActivationToken(capturedTokens[0]);
    assert.equal(checkOld.valid, false);
    assert.equal(checkOld.reason, 'USED');

    // Fast-forward next_retry_at to simulate backoff elapsed, then retry with success
    await pool.query(
      `UPDATE public.email_outbox SET next_retry_at = NOW() - interval '1 second' WHERE id = $1;`,
      [enq1.id]
    );
    const retryRes = await processEmailOutboxBatch('worker_retry', 5, {
      sender: async ({ text }) => {
        const match = text.match(/token=([^\s]+)/);
        if (match) capturedTokens.push(decodeURIComponent(match[1]));
        return { sent: true, configured: true, messageId: 'msg_retry_ok' };
      },
    });
    assert.deepEqual(retryRes, { claimed: 1, sent: 1, retried: 0, failed: 0 });
    assert.equal(capturedTokens.length, 2);
    assert.notEqual(capturedTokens[0], capturedTokens[1]);

    // Old token still rejected; new token works once and is single-use
    assert.equal((await validateStudentActivationToken(capturedTokens[0])).valid, false);
    assert.equal((await validateStudentActivationToken(capturedTokens[1])).valid, true);
    const act1 = await activateStudentAccountWithToken({
      rawToken: capturedTokens[1],
      newPassword: 'StrongPassword123!',
    });
    assert.equal(act1.success, true);
    const act1Replay = await activateStudentAccountWithToken({
      rawToken: capturedTokens[1],
      newPassword: 'StrongPassword123!',
    });
    assert.equal(act1Replay.success, false);

    // Payload and body cleared on sent
    const sentRow = await pool.query(
      `SELECT status, payload, body_html, body_text FROM public.email_outbox WHERE id = $1;`,
      [enq1.id]
    );
    assert.equal(sentRow.rows[0].status, 'sent');
    assert.equal(sentRow.rows[0].payload, null);
    assert.equal(sentRow.rows[0].body_html, null);
    assert.equal(sentRow.rows[0].body_text, null);

    // 3. Permanent SMTP failure -> fails immediately, invalidates token, clears payload
    const enqPerm = await enqueueEmailOutboxEvent({
      eventKey: 'confirm:usr_inv_2:1',
      category: 'welcome',
      templateKey: 'student_email_confirmation',
      payload: { userId: 'usr_inv_2', recipientName: 'Invited Two' },
      toEmail: 'inv2@example.test',
      subject: 'Confirm',
    });
    const permTokens = [];
    const permRes = await processEmailOutboxBatch('worker_perm', 5, {
      sender: async ({ text }) => {
        const match = text.match(/token=([^\s]+)/);
        if (match) permTokens.push(decodeURIComponent(match[1]));
        return { sent: false, configured: true, errorCode: 'EAUTH' };
      },
    });
    assert.deepEqual(permRes, { claimed: 1, sent: 0, retried: 0, failed: 1 });
    assert.equal((await validateStudentActivationToken(permTokens[0])).valid, false);
    const permRow = await pool.query(
      `SELECT status, payload, body_html, body_text FROM public.email_outbox WHERE id = $1;`,
      [enqPerm.id]
    );
    assert.equal(permRow.rows[0].status, 'failed');
    assert.equal(permRow.rows[0].payload, null);

    // 4. Unexpected worker exception -> invalidates minted token & schedules retry
    const enqEx = await enqueueEmailOutboxEvent({
      eventKey: 'invite:usr_inv_3:enr_3',
      category: 'welcome',
      templateKey: 'student_invitation',
      payload: { userId: 'usr_inv_3', recipientName: 'Invited Three' },
      toEmail: 'inv3@example.test',
      subject: 'Welcome',
    });
    const exTokens = [];
    const exRes = await processEmailOutboxBatch('worker_ex', 5, {
      sender: async ({ text }) => {
        const match = text.match(/token=([^\s]+)/);
        if (match) exTokens.push(decodeURIComponent(match[1]));
        throw new Error('UNEXPECTED_SOCKET_CRASH');
      },
    });
    assert.deepEqual(exRes, { claimed: 1, sent: 0, retried: 1, failed: 0 });
    assert.equal((await validateStudentActivationToken(exTokens[0])).valid, false);
    await pool.query(`DELETE FROM public.email_outbox WHERE id = $1;`, [enqEx.id]);

    // 5. Concurrent worker isolation
    await enqueueEmailOutboxEvent({
      eventKey: 'enroll_el:enr_c1',
      category: 'enrollment_confirmation',
      templateKey: 'elearning_enrollment',
      payload: { recipientName: 'S1', courseTitle: 'SQL' },
      toEmail: 's1@example.test',
      subject: 'Enrolled SQL',
    });
    await enqueueEmailOutboxEvent({
      eventKey: 'enroll_el:enr_c2',
      category: 'enrollment_confirmation',
      templateKey: 'elearning_enrollment',
      payload: { recipientName: 'S2', courseTitle: 'Python for AI' },
      toEmail: 's2@example.test',
      subject: 'Enrolled Python',
    });
    const sentRecipients = [];
    const [cw1, cw2] = await Promise.all([
      processEmailOutboxBatch('cw_1', 1, {
        sender: async ({ toEmail }) => {
          sentRecipients.push(toEmail);
          await new Promise((r) => setTimeout(r, 30));
          return { sent: true, configured: true, messageId: 'm1' };
        },
      }),
      processEmailOutboxBatch('cw_2', 1, {
        sender: async ({ toEmail }) => {
          sentRecipients.push(toEmail);
          await new Promise((r) => setTimeout(r, 30));
          return { sent: true, configured: true, messageId: 'm2' };
        },
      }),
    ]);
    assert.equal(cw1.sent, 1);
    assert.equal(cw2.sent, 1);
    assert.equal(new Set(sentRecipients).size, 2);

    // 6. Lease expiration, recovery & stale worker cannot overwrite newer worker result
    const enqLease = await enqueueEmailOutboxEvent({
      eventKey: 'invite:usr_inv_4:enr_4',
      category: 'welcome',
      templateKey: 'student_invitation',
      payload: { userId: 'usr_inv_4', recipientName: 'Invited Four' },
      toEmail: 'inv4@example.test',
      subject: 'Welcome',
    });
    let staleWorkerDone;
    const stalePromise = processEmailOutboxBatch('stale_worker', 1, {
      leaseSeconds: 1,
      sender: async () => {
        await new Promise((r) => setTimeout(r, 1250));
        return { sent: false, configured: true, errorCode: 'ETIMEDOUT' };
      },
    }).then((res) => {
      staleWorkerDone = res;
    });

    // Wait for 1s lease to expire, then let recovery_worker reclaim and send
    await new Promise((r) => setTimeout(r, 1100));
    const recoveryRes = await processEmailOutboxBatch('recovery_worker', 1, {
      sender: async () => ({ sent: true, configured: true, messageId: 'recovered_ok' }),
    });
    await stalePromise;
    assert.deepEqual(recoveryRes, { claimed: 1, sent: 1, retried: 0, failed: 0 });
    assert.deepEqual(staleWorkerDone, { claimed: 1, sent: 0, retried: 0, failed: 0 });

    const finalLeaseRow = await pool.query(
      `SELECT status FROM public.email_outbox WHERE id = $1;`,
      [enqLease.id]
    );
    assert.equal(finalLeaseRow.rows[0].status, 'sent');

    // 7. Active student exclusion (never mints token, never calls sender, marks failed, clears payload)
    let activeSenderCalled = false;
    const enqAct = await enqueueEmailOutboxEvent({
      eventKey: 'invite:usr_act_1:enr_5',
      category: 'welcome',
      templateKey: 'student_invitation',
      payload: { userId: 'usr_act_1', recipientName: 'Active Student' },
      toEmail: 'act1@example.test',
      subject: 'Welcome',
    });
    const actRes = await processEmailOutboxBatch('worker_act', 5, {
      sender: async () => {
        activeSenderCalled = true;
        return { sent: true, configured: true, messageId: 'nope' };
      },
    });
    assert.equal(activeSenderCalled, false);
    assert.deepEqual(actRes, { claimed: 1, sent: 0, retried: 0, failed: 1 });
    const actRow = await pool.query(
      `SELECT status, last_error, payload FROM public.email_outbox WHERE id = $1;`,
      [enqAct.id]
    );
    assert.equal(actRow.rows[0].status, 'failed');
    assert.equal(actRow.rows[0].last_error, 'ACCOUNT_ALREADY_ACTIVE_OR_INELIGIBLE');
    assert.equal(actRow.rows[0].payload, null);
    const actToks = await pool.query(
      `SELECT id FROM public.password_reset_tokens WHERE user_id = 'usr_act_1';`
    );
    assert.equal(actToks.rows.length, 0);

    // 8. inv_% token isolation from password reset queries
    const invHash = crypto.createHash('sha256').update('unused-inv-check').digest('hex');
    await pool.query(
      `INSERT INTO public.password_reset_tokens (id, user_id, token_hash, expires_at, created_at)
       VALUES ('inv_iso_001', 'usr_inv_2', $1, NOW() + interval '24 hours', NOW());`,
      [invHash]
    );
    const pwRes = await pool.query(
      `SELECT id FROM public.password_reset_tokens
       WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW() AND id NOT LIKE 'inv_%';`,
      [invHash]
    );
    assert.equal(pwRes.rows.length, 0);

    console.log('ALL_DIRECT_EMAIL_OUTBOX_TESTS_PASSED');
  } finally {
    await pool.end();
  }
}

await runDirectOutboxIntegrationTests();
