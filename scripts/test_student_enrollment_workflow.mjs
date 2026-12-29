import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';

async function runEmailTemplateTests() {
  const tplSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/lib/email/templates.ts'),
    'utf8'
  );
  assert.ok(tplSrc.includes('Welcome to YSM INFOTECH — Activate Your Student Account'));
  assert.ok(tplSrc.includes('Confirm Your Email — YSM INFOTECH'));
  assert.ok(tplSrc.includes('Your E-Learning Enrollment Is Confirmed — YSM INFOTECH'));
  assert.ok(tplSrc.includes('Your Live Training Enrollment Is Confirmed — YSM INFOTECH'));

  const mailerSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/lib/email/mailer.ts'),
    'utf8'
  );
  assert.ok(mailerSrc.includes('sendEmailWithIdempotencyAndRetry'));
  assert.ok(mailerSrc.includes('recentEmailKeys'));
}

async function runPostgresIntegrationTests() {
  const dbUrl = process.env.LOCAL_TEST_DATABASE_URL;
  if (!dbUrl) throw new Error('LOCAL_TEST_DATABASE_URL is required');
  const parsed = new URL(dbUrl);
  assert.ok(['127.0.0.1', 'localhost', '::1'].includes(parsed.hostname));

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
    ];
    for (const m of migrations) {
      await pool.query(fs.readFileSync(path.join(process.cwd(), m), 'utf8'));
    }

    await pool.query(`
      INSERT INTO public.users (id, email, password_hash, salt, name, role, is_active)
      VALUES
        ('usr_inst_001', 'inst@example.test', 'h', 's', 'Dr. Rajesh Varma', 'instructor', TRUE),
        ('usr_stu_existing', 'existing.stu@example.test', 'h', 's', 'Existing Student', 'student', TRUE),
        ('usr_stu_race1', 'race1@example.test', 'h', 's', 'Race Student 1', 'student', TRUE),
        ('usr_stu_race2', 'race2@example.test', 'h', 's', 'Race Student 2', 'student', TRUE);

      INSERT INTO public.course_categories (id, slug, name, description, display_order, is_active)
      VALUES
        ('cat_da', 'data-analytics', 'Data Analytics', 'Analytics', 1, TRUE),
        ('cat_cloud', 'cloud-devops', 'Cloud & DevOps', 'Cloud', 4, TRUE)
      ON CONFLICT (id) DO NOTHING;

      INSERT INTO public.courses (id, slug, title, description, category_id, category_slug, category_name, delivery_type, supports_e_learning, supports_live_training, duration, training_mode, thumbnail_url, banner_url, instructor_id, instructor_name, is_published, status, display_order)
      VALUES
        ('crs_advanced_excel_with_ai', 'advanced-excel-with-ai', 'Advanced Excel with AI', 'Excel', 'cat_da', 'data-analytics', 'Data Analytics', 'RECORDED_SELF_PACED', TRUE, FALSE, '6 Weeks', 'Self-Paced', '/t.png', '/b.png', 'usr_inst_001', 'Dr. Rajesh Varma', TRUE, 'published', 1),
        ('crs_sql', 'sql', 'SQL', 'SQL', 'cat_da', 'data-analytics', 'Data Analytics', 'LIVE_INSTRUCTOR_LED', FALSE, TRUE, '6 Weeks', 'Live', '/t.png', '/b.png', 'usr_inst_001', 'Dr. Rajesh Varma', TRUE, 'published', 2),
        ('crs_business_analyst_ai', 'business-analyst-ai', 'Business Analyst-AI', 'BA', 'cat_da', 'data-analytics', 'Data Analytics', 'LIVE_INSTRUCTOR_LED', FALSE, TRUE, '6 Weeks', 'Live', '/t.png', '/b.png', 'usr_inst_001', 'Dr. Rajesh Varma', FALSE, 'archived', 12)
      ON CONFLICT (id) DO NOTHING;
    `);
    await pool.query(fs.readFileSync(path.join(process.cwd(), 'supabase/migrations/20261226000002_add_missing_approved_courses.sql'), 'utf8'));
    await pool.query(fs.readFileSync(path.join(process.cwd(), 'supabase/migrations/20261229000000_enable_dual_mode_approved_courses.sql'), 'utf8'));

    // Verify all seeded approved courses now support BOTH modes while archived course stays untouched
    const dualCheck = await pool.query(`
      SELECT id, supports_e_learning, supports_live_training
      FROM public.courses
      ORDER BY id ASC;
    `);
    for (const r of dualCheck.rows) {
      if (r.id === 'crs_business_analyst_ai') {
        assert.equal(r.supports_e_learning, false, 'Archived course must stay untouched');
        assert.equal(r.supports_live_training, true, 'Archived course must stay untouched');
      } else {
        assert.equal(r.supports_e_learning, true, `${r.id} must support E-Learning`);
        assert.equal(r.supports_live_training, true, `${r.id} must support Live Training`);
      }
    }

    // Create a 1-seat batch for Databricks to test concurrency + capacity enforcement
    await pool.query(`
      INSERT INTO public.live_batches (id, course_id, batch_code, title, start_date, end_date, schedule_description, instructor_id, instructor_name, max_capacity, status, is_published)
      VALUES
        ('bat_db_cap1', 'crs_databricks', 'BAT-DB-CAP1', 'Databricks 1-Seat Cohort', '2027-02-01', '2027-04-01', 'Sat-Sun 9AM IST', 'usr_inst_001', 'Dr. Rajesh Varma', 1, 'upcoming', TRUE),
        ('bat_sql_cancelled', 'crs_sql', 'BAT-SQL-CANC', 'Cancelled SQL Cohort', '2027-02-01', '2027-04-01', 'Mon-Fri 7AM', 'usr_inst_001', 'Dr. Rajesh Varma', 20, 'cancelled', FALSE);
    `);

    // 1. E-Learning enrollment on dual-mode Databricks (no batch)
    await pool.query(`
      INSERT INTO public.enrollments (id, student_id, course_id, delivery_type, batch_id, source, status)
      VALUES ('enr_el_db', 'usr_stu_existing', 'crs_databricks', 'RECORDED_SELF_PACED', NULL, 'manual_admin', 'active');
    `);
    const elCheck = await pool.query(`SELECT delivery_type::text, batch_id FROM public.enrollments WHERE id = 'enr_el_db'`);
    assert.equal(elCheck.rows[0].delivery_type, 'RECORDED_SELF_PACED');
    assert.equal(elCheck.rows[0].batch_id, null);

    // 2. Concurrent last-seat race test on bat_db_cap1 (only 1 of 2 concurrent transactions may succeed)
    async function attemptAtomicBatchEnroll(studentId) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const bRes = await client.query(
          `SELECT id, max_capacity FROM public.live_batches WHERE id = 'bat_db_cap1' FOR UPDATE`
        );
        const capRes = await client.query(
          `SELECT COUNT(*)::int AS cnt FROM public.batch_enrollments WHERE batch_id = 'bat_db_cap1' AND status = 'active'`
        );
        if (Number(capRes.rows[0].cnt) >= Number(bRes.rows[0].max_capacity)) {
          await client.query('ROLLBACK');
          return { ok: false, reason: 'BATCH_FULL' };
        }
        await client.query(
          `INSERT INTO public.enrollments (id, student_id, course_id, delivery_type, batch_id, source, status)
           VALUES ($1, $2, 'crs_databricks', 'LIVE_INSTRUCTOR_LED', 'bat_db_cap1', 'manual_admin', 'active')`,
          [`enr_race_${studentId}`, studentId]
        );
        await client.query(
          `INSERT INTO public.batch_enrollments (id, batch_id, student_id, course_id, status)
           VALUES ($1, 'bat_db_cap1', $2, 'crs_databricks', 'active')`,
          [`benr_race_${studentId}`, studentId]
        );
        await client.query('COMMIT');
        return { ok: true };
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
    }

    const [r1, r2] = await Promise.all([
      attemptAtomicBatchEnroll('usr_stu_race1'),
      attemptAtomicBatchEnroll('usr_stu_race2'),
    ]);
    const wins = [r1, r2].filter((r) => r.ok).length;
    const fulls = [r1, r2].filter((r) => !r.ok && r.reason === 'BATCH_FULL').length;
    assert.equal(wins, 1, 'Exactly one concurrent admin may claim the final batch seat');
    assert.equal(fulls, 1, 'Second concurrent admin must receive BATCH_FULL');

    // 3. New student invitation token lifecycle (inactive until activated, single-use, expired rejected)
    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    await pool.query(
      `INSERT INTO public.users (id, email, password_hash, salt, name, role, is_active, session_version)
       VALUES ('usr_stu_inv', 'invited.stu@example.test', 'placeholder_h', 'placeholder_s', 'Invited Student', 'student', FALSE, 1)`
    );
    await pool.query(
      `INSERT INTO public.password_reset_tokens (id, user_id, token_hash, expires_at)
       VALUES ('inv_test_1', 'usr_stu_inv', $1, NOW() + interval '24 hours')`,
      [tokenHash]
    );

    const invUser = await pool.query(`SELECT is_active FROM public.users WHERE id = 'usr_stu_inv'`);
    assert.equal(invUser.rows[0].is_active, false, 'Invited account must start inactive');

    // Activate once
    const actRes = await pool.query(
      `UPDATE public.password_reset_tokens SET used_at = NOW() WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW() RETURNING user_id`,
      [tokenHash]
    );
    assert.equal(actRes.rows.length, 1);
    await pool.query(`UPDATE public.users SET is_active = TRUE, session_version = session_version + 1 WHERE id = $1`, [
      actRes.rows[0].user_id,
    ]);

    // Reusing the same token must fail
    const reuseRes = await pool.query(
      `UPDATE public.password_reset_tokens SET used_at = NOW() WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW() RETURNING user_id`,
      [tokenHash]
    );
    assert.equal(reuseRes.rows.length, 0, 'Activation token must be single-use');

    // Expired token must fail
    const expTokenHash = crypto.createHash('sha256').update('expired-token-value').digest('hex');
    await pool.query(
      `INSERT INTO public.password_reset_tokens (id, user_id, token_hash, expires_at)
       VALUES ('inv_test_exp', 'usr_stu_inv', $1, NOW() - interval '1 hour')`,
      [expTokenHash]
    );
    const expRes = await pool.query(
      `SELECT id FROM public.password_reset_tokens WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()`,
      [expTokenHash]
    );
    assert.equal(expRes.rows.length, 0, 'Expired activation token must be rejected');
  } finally {
    await pool.end();
  }
}

await runEmailTemplateTests();
await runPostgresIntegrationTests();
console.log('ALL STUDENT ENROLLMENT, CONCURRENCY, EMAIL & ACTIVATION TESTS PASSED.');
