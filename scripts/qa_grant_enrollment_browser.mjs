import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { Pool } from 'pg';

const BASE_URL = process.env.QA_BASE_URL || 'http://127.0.0.1:3012';
const DB_URL = process.env.LOCAL_TEST_DATABASE_URL;
const ARTIFACT_DIR =
  process.env.ARTIFACT_DIR ||
  '/Users/balakrishna/.gemini/antigravity/brain/b24d1221-c4cf-483c-b939-f0f79f965380';

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

async function seedQaDatabase() {
  if (!DB_URL) throw new Error('LOCAL_TEST_DATABASE_URL is required');
  const parsed = new URL(DB_URL);
  assert.ok(['127.0.0.1', 'localhost', '::1'].includes(parsed.hostname));

  const pool = new Pool({ connectionString: DB_URL });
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
      'supabase/migrations/20261224000002_student_engagement_followups.sql',
      'supabase/migrations/20261224000003_checkout_payment_lifecycle.sql',
      'supabase/migrations/20261226000000_single_session_and_mfa.sql',
      'supabase/migrations/20261226000001_dual_mfa_settings_and_email_otp.sql',
      'supabase/migrations/20261226000002_add_missing_approved_courses.sql',
    ];
    for (const m of migrations) {
      await pool.query(fs.readFileSync(path.join(process.cwd(), m), 'utf8'));
    }

    const { salt, hash } = hashPassword('QaAdminPass123!');
    await pool.query(
      `INSERT INTO public.users (id, email, password_hash, salt, name, role, is_active)
       VALUES
         ('usr_qa_admin', 'qa.admin@example.test', $1, $2, 'QA Admin', 'admin', TRUE),
         ('usr_inst_001', 'qa.inst@example.test', $1, $2, 'Dr. Rajesh Varma', 'instructor', TRUE),
         ('usr_qa_stu', 'qa.student@example.test', $1, $2, 'QA Student', 'student', TRUE)`,
      [hash, salt]
    );
    await pool.query(`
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

    await pool.query(`
      INSERT INTO public.live_batches (id, course_id, batch_code, title, start_date, end_date, schedule_description, instructor_id, instructor_name, max_capacity, status, is_published)
      VALUES
        ('bat_sql_1', 'crs_sql', 'BAT-SQL-01', 'SQL Morning Cohort', '2027-02-01', '2027-03-15', 'Mon-Fri 7:00 AM IST', 'usr_inst_001', 'Dr. Rajesh Varma', 25, 'upcoming', TRUE),
        ('bat_db_1', 'crs_databricks', 'BAT-DB-01', 'Databricks Lakehouse Cohort', '2027-02-10', '2027-04-10', 'Sat-Sun 9:00 AM IST', 'usr_inst_001', 'Dr. Rajesh Varma', 30, 'upcoming', TRUE);
    `);
  } finally {
    await pool.end();
  }
}

async function main() {
  await seedQaDatabase();
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  try {
    await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
    await page.locator('input[name="email"], input[type="email"]').fill('qa.admin@example.test');
    await page.locator('input[name="password"], input[type="password"]').fill('QaAdminPass123!');
    await page.getByRole('button', { name: /sign in/i }).click();
    await page.waitForURL(/\/admin/, { timeout: 15000 });

    await page.goto(`${BASE_URL}/admin/students`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: '+ Grant Enrollment' }).click();
    await page.waitForSelector('[role="dialog"]', { timeout: 10000 });

    const dialog = page.locator('[role="dialog"]');
    const courseSelect = dialog.locator('#grant-course-select');
    const optionsText = await courseSelect.innerText();
    assert.equal(optionsText.includes('Business Analyst-AI'), false, 'Business Analyst-AI must not appear in course selector');
    assert.ok(optionsText.includes('Databricks (E-Learning + Live Training)'));

    // 1. Select E-Learning-only course -> only E-Learning card shown, no batch selector
    await courseSelect.selectOption('crs_advanced_excel_with_ai');
    assert.equal(await dialog.getByRole('button', { name: /Live Training/i }).count(), 0);
    assert.equal(await dialog.locator('#grant-batch-select').count(), 0);

    // 2. Select Live-only course (SQL) -> only Live Training card shown, batch selector appears
    await courseSelect.selectOption('crs_sql');
    assert.equal(await dialog.getByRole('button', { name: /E-Learning/i }).count(), 0);
    assert.equal(await dialog.locator('#grant-batch-select').count(), 1);

    // 3. Select Dual-Mode course (Databricks) -> BOTH cards shown; switch to Live Training -> batch selector appears
    await courseSelect.selectOption('crs_databricks');
    assert.equal(await dialog.getByRole('button', { name: /E-Learning/i }).count(), 1);
    assert.equal(await dialog.getByRole('button', { name: /Live Training/i }).count(), 1);
    await dialog.getByRole('button', { name: /Live Training/i }).click();
    assert.equal(await dialog.locator('#grant-batch-select').count(), 1);

    // Fill existing student email and capture desktop screenshot
    await dialog.locator('#grant-student-email').fill('qa.student@example.test');
    await dialog.locator('#grant-student-email').blur();
    await page.waitForSelector('text=Existing active student', { timeout: 5000 });
    await dialog.screenshot({ path: path.join(ARTIFACT_DIR, 'qa_grant_enrollment_desktop.png') });

    // Submit Live Training enrollment for qa.student@example.test
    await dialog.getByRole('button', { name: 'Grant Access' }).click();
    await page.waitForSelector('text=Granted Live Training access to "Databricks"', { timeout: 10000 });

    // 4. Test New Student Invitation + E-Learning on Mobile viewport (390x844)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: '+ Grant Enrollment' }).click();
    await page.waitForSelector('[role="dialog"]', { timeout: 10000 });
    await dialog.locator('#grant-student-email').fill('brand.new.student@example.test');
    await dialog.locator('#grant-student-email').blur();
    await page.waitForSelector('text=New student: an inactive account will be created', { timeout: 5000 });
    await dialog.locator('#grant-course-select').selectOption('crs_advanced_excel_with_ai');
    const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    assert.equal(mobileOverflow, false, 'Mobile horizontal overflow detected');
    await dialog.screenshot({ path: path.join(ARTIFACT_DIR, 'qa_grant_enrollment_mobile.png') });

    await dialog.getByRole('button', { name: 'Grant Access' }).click();
    await page.waitForSelector('text=New student account created and activation email dispatched', { timeout: 10000 });

    console.log('ALL GRANT ENROLLMENT BROWSER QA CHECKS PASSED.');
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error('GRANT ENROLLMENT BROWSER QA FAILED:', err);
  process.exit(1);
});
