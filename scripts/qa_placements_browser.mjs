import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { Pool } from 'pg';

const BASE_URL = process.env.QA_BASE_URL || 'http://127.0.0.1:3011';
const DB_URL = process.env.LOCAL_TEST_DATABASE_URL;
const ARTIFACT_DIR =
  process.env.ARTIFACT_DIR ||
  '/Users/balakrishna/.gemini/antigravity/brain/b24d1221-c4cf-483c-b939-f0f79f965380';

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

async function seedDatabase() {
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
      'supabase/migrations/20261224000004_placement_profiles.sql',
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
         ('usr_inst_001', 'qa.inst@example.test', $1, $2, 'Dr. Rajesh Varma', 'instructor', TRUE)
       ON CONFLICT (id) DO NOTHING`,
      [hash, salt]
    );

    await pool.query(`
      INSERT INTO public.course_categories (id, slug, name, description, display_order, is_active)
      VALUES ('cat_da', 'data-analytics', 'Data Analytics', 'Analytics', 1, TRUE)
      ON CONFLICT (id) DO NOTHING;

      INSERT INTO public.courses (id, slug, title, description, category_id, category_slug, category_name, delivery_type, duration, training_mode, thumbnail_url, banner_url, instructor_id, instructor_name, is_published, status, display_order)
      VALUES
        ('crs_sql', 'sql', 'SQL', 'SQL', 'cat_da', 'data-analytics', 'Data Analytics', 'LIVE_INSTRUCTOR_LED', '6 Weeks', 'Live', '/logos/tools/postgresql.svg', '/images/hero/ysm-about-learning-hero.jpg', 'usr_inst_001', 'Dr. Rajesh Varma', TRUE, 'published', 2),
        ('crs_python_for_ai', 'python-for-ai', 'Python for AI', 'Python', 'cat_da', 'data-analytics', 'Data Analytics', 'RECORDED_SELF_PACED', '8 Weeks', 'Self-Paced', '/logos/tools/python.svg', '/images/hero/ysm-about-learning-hero.jpg', 'usr_inst_001', 'Dr. Rajesh Varma', TRUE, 'published', 6)
      ON CONFLICT (id) DO NOTHING;
    `);

    const supaBase = (process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://zktbvxkgupuqgunryvqg.supabase.co').replace(/\/+$/, '');
    const img1 = `${supaBase}/storage/v1/object/public/placement-assets/candidates/11111111-1111-4111-8111-111111111111.jpg`;
    const img2 = `${supaBase}/storage/v1/object/public/placement-assets/candidates/22222222-2222-4222-8222-222222222222.jpg`;
    const img3 = `${supaBase}/storage/v1/object/public/placement-assets/candidates/33333333-3333-4333-8333-333333333333.jpg`;

    await pool.query(
      `INSERT INTO public.placement_profiles (id, candidate_name, candidate_image_url, company_name, job_title, course_id, placement_date, is_featured, display_order, consent_confirmed, consent_recorded_at, status)
       VALUES
         ('plc_qa_1', 'Ananya Sharma', $1, 'Deloitte', 'Data Analyst', 'crs_sql', '2026-12-15', TRUE, 1, TRUE, NOW(), 'published'),
         ('plc_qa_2', 'Karthik Reddy', $2, 'Infosys', 'Python AI Developer', 'crs_python_for_ai', '2026-12-10', FALSE, 2, TRUE, NOW(), 'published'),
         ('plc_qa_3', 'Meera Nair', $3, 'Accenture', 'BI Consultant', 'crs_sql', '2026-12-05', FALSE, 3, TRUE, NOW(), 'published'),
         ('plc_qa_draft', 'Hidden Draft Candidate', $1, 'HiddenCorp', 'Draft Role', 'crs_sql', '2026-12-20', TRUE, 0, TRUE, NOW(), 'draft'),
         ('plc_qa_unconsented', 'Unconsented Candidate', $1, 'NoConsentCorp', 'Hidden Role', 'crs_sql', '2026-12-20', TRUE, 0, FALSE, NULL, 'draft')`,
      [img1, img2, img3]
    );
  } finally {
    await pool.end();
  }
}

async function main() {
  await seedDatabase();

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  try {
    // 1. Desktop Homepage QA
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    const section = page.locator('#placements');
    await section.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);

    const bodyText = await section.innerText();
    assert.equal(bodyText.includes('Hidden Draft Candidate'), false, 'Draft placement must not appear');
    assert.equal(bodyText.includes('Unconsented Candidate'), false, 'Unconsented placement must not appear');
    assert.ok(bodyText.includes('Ananya Sharma'), 'First published placement must appear');

    // Check card max-width <= 440px and 0 horizontal overflow
    const desktopMetrics = await page.evaluate(() => {
      const card = document.querySelector('#placement-slider > div');
      const imgWrap = document.querySelector('#placement-slider .aspect-\\[4\\/3\\]');
      const rect = card ? card.getBoundingClientRect() : null;
      const imgRect = imgWrap ? imgWrap.getBoundingClientRect() : null;
      return {
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        cardWidth: rect ? Math.round(rect.width) : 0,
        imgRatio: imgRect ? Number((imgRect.width / imgRect.height).toFixed(2)) : 0,
      };
    });
    assert.ok(desktopMetrics.scrollWidth <= desktopMetrics.innerWidth, 'Desktop horizontal overflow detected');
    assert.ok(desktopMetrics.cardWidth <= 445 && desktopMetrics.cardWidth >= 320, `Unexpected card width: ${desktopMetrics.cardWidth}`);
    assert.ok(Math.abs(desktopMetrics.imgRatio - 1.33) < 0.08, `Unexpected image aspect ratio: ${desktopMetrics.imgRatio}`);

    await section.screenshot({ path: path.join(ARTIFACT_DIR, 'qa_placements_desktop.png') });

    // 2. Auto-advance after 5 seconds (01 / 03 -> 02 / 03)
    const counter = section.locator('span.tabular-nums');
    assert.equal((await counter.innerText()).trim(), '01 / 03');
    await page.waitForTimeout(5400);
    assert.equal((await counter.innerText()).trim(), '02 / 03', 'Carousel must auto-advance after 5s');

    // 3. Manual Prev/Next & Indicators
    await section.getByRole('button', { name: 'Next placement story' }).click();
    assert.equal((await counter.innerText()).trim(), '03 / 03');
    await section.getByRole('button', { name: 'Previous placement story' }).click();
    assert.equal((await counter.innerText()).trim(), '02 / 03');
    await section.getByRole('tab', { name: 'View placement story 1' }).click();
    assert.equal((await counter.innerText()).trim(), '01 / 03');

    // 4. Pause on hover
    await page.locator('#placement-slider').hover();
    await page.waitForTimeout(5300);
    assert.equal((await counter.innerText()).trim(), '01 / 03', 'Carousel must pause on hover');

    // Move mouse away and test keyboard focus pause
    await page.mouse.move(10, 10);
    await page.locator('#placement-slider').focus();
    await page.waitForTimeout(5300);
    assert.equal((await counter.innerText()).trim(), '01 / 03', 'Carousel must pause on keyboard focus');

    // 5. Tablet (768x1024)
    await page.setViewportSize({ width: 768, height: 1024 });
    await section.scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);
    const tabletOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    assert.equal(tabletOverflow, false, 'Tablet horizontal overflow detected');
    await section.screenshot({ path: path.join(ARTIFACT_DIR, 'qa_placements_tablet.png') });

    // 6. Mobile (390x844)
    await page.setViewportSize({ width: 390, height: 844 });
    await section.scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);
    const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    assert.equal(mobileOverflow, false, 'Mobile horizontal overflow detected');
    await section.screenshot({ path: path.join(ARTIFACT_DIR, 'qa_placements_mobile.png') });

    // 7. Admin Login -> Edit placement -> Verify on Homepage -> Unpublish -> Verify removal
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
    await page.locator('input[name="email"], input[type="email"]').fill('qa.admin@example.test');
    await page.locator('input[name="password"], input[type="password"]').fill('QaAdminPass123!');
    await page.getByRole('button', { name: /sign in/i }).click();
    await page.waitForURL(/\/admin/, { timeout: 15000 });

    await page.goto(`${BASE_URL}/admin/placements`, { waitUntil: 'networkidle' });
    const row1 = page.locator('tr', { hasText: 'Ananya Sharma' });
    await row1.getByRole('button', { name: 'Edit' }).click();

    await page.locator('input[value="Ananya Sharma"]').fill('Ananya Sharma Updated');
    await page.locator('input[value="Data Analyst"]').fill('Lead Data Scientist');
    await page.locator('input[value="Deloitte"]').fill('Microsoft');
    await page.getByRole('button', { name: 'Save Changes' }).click();
    await page.waitForSelector('td:has-text("Ananya Sharma Updated")', { timeout: 10000 });

    // Refresh homepage and verify updated details
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.locator('#placements').scrollIntoViewIfNeeded();
    const updatedText = await page.locator('#placements').innerText();
    assert.ok(updatedText.includes('Ananya Sharma Updated'));
    assert.ok(updatedText.includes('Lead Data Scientist'));
    assert.ok(updatedText.includes('Microsoft'));

    // Unpublish Ananya Sharma Updated
    await page.goto(`${BASE_URL}/admin/placements`, { waitUntil: 'networkidle' });
    const rowUpdated = page.locator('tr', { hasText: 'Ananya Sharma Updated' });
    await rowUpdated.getByRole('button', { name: 'Published' }).click();
    await page.waitForTimeout(800);

    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.locator('#placements').scrollIntoViewIfNeeded();
    const afterUnpublishText = await page.locator('#placements').innerText();
    assert.equal(afterUnpublishText.includes('Ananya Sharma Updated'), false, 'Unpublished placement must disappear from homepage');
    assert.equal((await page.locator('#placements span.tabular-nums').innerText()).trim(), '01 / 02');

    console.log('ALL BROWSER QA PLACEMENT CHECKS PASSED.');
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error('BROWSER QA FAILED:', err);
  process.exit(1);
});
