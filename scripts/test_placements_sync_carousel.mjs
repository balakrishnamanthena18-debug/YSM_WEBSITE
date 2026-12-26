import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';

async function runStaticChecks() {
  const sectionSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/PlacementSection.tsx'),
    'utf8'
  );
  assert.ok(sectionSrc.includes('AUTO_ADVANCE_MS = 5000'), 'Auto-advance must be 5000ms');
  assert.ok(sectionSrc.includes('max-w-[440px]'), 'Card max width must be 440px');
  assert.ok(sectionSrc.includes('aspect-[4/3]'), 'Image container must enforce 4:3 aspect ratio');
  assert.ok(sectionSrc.includes('object-cover'), 'Image must use object-cover');
  assert.ok(sectionSrc.includes('IntersectionObserver'), 'Timer must pause/stop when not visible');
  assert.ok(sectionSrc.includes('visibilitychange'), 'Timer must stop when tab is hidden');
  assert.ok(sectionSrc.includes('prefers-reduced-motion'), 'Carousel must respect prefers-reduced-motion');
  assert.ok(sectionSrc.includes('onFocusCapture'), 'Carousel must pause on keyboard focus');

  const actionsSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/app/actions/admin-placements.ts'),
    'utf8'
  );
  const revalCount = (actionsSrc.match(/revalidatePath\('\/'\)/g) || []).length;
  assert.ok(revalCount >= 5, 'All placement mutation actions must revalidate /');

  const apiSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/app/api/placements/route.ts'),
    'utf8'
  );
  assert.ok(apiSrc.includes("export const dynamic = 'force-dynamic'"));
  assert.ok(apiSrc.includes('no-store'));
}

async function runPostgresChecks() {
  const dbUrl = process.env.LOCAL_TEST_DATABASE_URL;
  if (!dbUrl) throw new Error('LOCAL_TEST_DATABASE_URL is required');
  const parsed = new URL(dbUrl);
  assert.ok(['localhost', '127.0.0.1', '::1'].includes(parsed.hostname));

  const pool = new Pool({ connectionString: dbUrl });
  try {
    await pool.query(`
      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS TEXT LANGUAGE SQL STABLE AS $$ SELECT NULL::TEXT $$;
      CREATE OR REPLACE FUNCTION auth.role() RETURNS TEXT LANGUAGE SQL STABLE AS $$ SELECT 'service_role'::TEXT $$;
    `);
    await pool.query(
      fs.readFileSync(path.join(process.cwd(), 'supabase/migrations/20261127000000_ysm_lms_production_schema.sql'), 'utf8')
    );
    await pool.query(
      fs.readFileSync(path.join(process.cwd(), 'supabase/migrations/20261224000004_placement_profiles.sql'), 'utf8')
    );

    await pool.query(`
      INSERT INTO users (id, email, password_hash, salt, name, role, is_active)
      VALUES ('usr_inst_p', 'inst.p@example.test', 'h', 's', 'Inst', 'instructor', TRUE);
      INSERT INTO course_categories (id, name, slug) VALUES ('cat_da', 'Data Analytics', 'data-analytics');
      INSERT INTO courses (id, slug, title, description, category_id, category_slug, category_name, delivery_type, duration, training_mode, thumbnail_url, banner_url, instructor_id, instructor_name, is_published, status, display_order)
      VALUES ('crs_sql', 'sql', 'SQL', 'd', 'cat_da', 'data-analytics', 'Data Analytics', 'LIVE_INSTRUCTOR_LED', '6 Weeks', 'Live', '/t.png', '/b.png', 'usr_inst_p', 'Inst', TRUE, 'published', 2);
    `);

    const publishedQuery = `
      SELECT p.id, p.candidate_name, p.candidate_image_url, p.company_name, p.job_title, p.placement_year, c.title AS course_title
      FROM public.placement_profiles p
      JOIN public.courses c ON c.id = p.course_id
      WHERE p.status = 'published'
        AND p.consent_confirmed = TRUE
        AND p.consent_recorded_at IS NOT NULL
        AND TRIM(p.candidate_name) <> ''
        AND TRIM(p.job_title) <> ''
        AND TRIM(p.company_name) <> ''
      ORDER BY p.is_featured DESC, p.placement_date DESC, p.display_order ASC, p.created_at DESC
    `;

    // 0. Empty state -> no placeholder records
    assert.equal((await pool.query(publishedQuery)).rows.length, 0);

    // 1. Insert draft & unconsented & published
    await pool.query(`
      INSERT INTO public.placement_profiles (id, candidate_name, candidate_image_url, company_name, job_title, course_id, placement_date, consent_confirmed, consent_recorded_at, status)
      VALUES
        ('plc_draft', 'Draft Student', '/img/1.jpg', 'Acme', 'Analyst', 'crs_sql', '2026-12-01', TRUE, NOW(), 'draft'),
        ('plc_pub_1', 'Aarav Rao', '/img/aarav.jpg', 'Infosys', 'Data Analyst', 'crs_sql', '2026-12-10', TRUE, NOW(), 'published');
    `);
    let res = await pool.query(publishedQuery);
    assert.equal(res.rows.length, 1);
    assert.equal(res.rows[0].candidate_name, 'Aarav Rao');

    // 2. Edit details and image
    await pool.query(`
      UPDATE public.placement_profiles
      SET job_title = 'Senior Data Analyst', candidate_image_url = '/img/aarav-v2.jpg'
      WHERE id = 'plc_pub_1'
    `);
    res = await pool.query(publishedQuery);
    assert.equal(res.rows[0].job_title, 'Senior Data Analyst');
    assert.equal(res.rows[0].candidate_image_url, '/img/aarav-v2.jpg');

    // 3. Unpublish removes from public display
    await pool.query(`UPDATE public.placement_profiles SET status = 'draft' WHERE id = 'plc_pub_1'`);
    res = await pool.query(publishedQuery);
    assert.equal(res.rows.length, 0);
  } finally {
    await pool.end();
  }
}

await runStaticChecks();
await runPostgresChecks();
console.log('ALL PLACEMENT SYNC & CAROUSEL TESTS PASSED.');
