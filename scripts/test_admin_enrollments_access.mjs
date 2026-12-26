import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';

const { Pool } = pg;

async function main() {
  const dbUrl = process.env.LOCAL_TEST_DATABASE_URL;
  if (!dbUrl) throw new Error('LOCAL_TEST_DATABASE_URL is required.');

  const parsed = new URL(dbUrl);
  if (!['127.0.0.1', 'localhost', '::1'].includes(parsed.hostname)) {
    throw new Error(`SAFETY ABORT: Refusing non-local PostgreSQL host ${parsed.hostname}`);
  }

  const pool = new Pool({ connectionString: dbUrl });

  try {
    await pool.query(`
      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS TEXT LANGUAGE SQL STABLE AS $$ SELECT NULL::TEXT $$;
      CREATE OR REPLACE FUNCTION auth.role() RETURNS TEXT LANGUAGE SQL STABLE AS $$ SELECT 'service_role'::TEXT $$;
    `);
    await pool.query(
      fs.readFileSync(
        path.join(process.cwd(), 'supabase/migrations/20261127000000_ysm_lms_production_schema.sql'),
        'utf8'
      )
    );

    // Seed synthetic student, courses, and batches
    await pool.query(`
      INSERT INTO users (id, email, password_hash, salt, name, role, is_active)
      VALUES
        ('usr_stu_enr', 'stu.enr@example.test', 'h', 's', 'Test Student', 'student', TRUE),
        ('usr_inst_enr', 'inst.enr@example.test', 'h', 's', 'Test Instructor', 'instructor', TRUE);

      INSERT INTO course_categories (id, name, slug)
      VALUES ('cat_1', 'Data & AI', 'data-ai');

      INSERT INTO courses (id, slug, title, description, category_id, category_slug, category_name, delivery_type, duration, training_mode, thumbnail_url, banner_url, instructor_id, instructor_name, status)
      VALUES
        ('crs_el_1', 'self-paced-sql', 'SQL Self-Paced', 'SQL course', 'cat_1', 'data-ai', 'Data & AI', 'RECORDED_SELF_PACED', '8 Weeks', 'Self-Paced', '/img/t.png', '/img/b.png', 'usr_inst_enr', 'Test Instructor', 'published'),
        ('crs_lv_1', 'live-python', 'Python Live Cohort', 'Python course', 'cat_1', 'data-ai', 'Data & AI', 'LIVE_INSTRUCTOR_LED', '8 Weeks', 'Live Online', '/img/t.png', '/img/b.png', 'usr_inst_enr', 'Test Instructor', 'published'),
        ('crs_lv_2', 'live-ml', 'ML Live Cohort', 'ML course', 'cat_1', 'data-ai', 'Data & AI', 'LIVE_INSTRUCTOR_LED', '8 Weeks', 'Live Online', '/img/t.png', '/img/b.png', 'usr_inst_enr', 'Test Instructor', 'published');

      INSERT INTO live_batches (id, course_id, batch_code, title, start_date, end_date, schedule_description, instructor_id, instructor_name, status, is_published)
      VALUES
        ('bat_lv_1', 'crs_lv_1', 'BAT-PY-01', 'Morning Cohort', '2027-01-10', '2027-02-28', 'Mon-Fri 7AM IST', 'usr_inst_enr', 'Test Instructor', 'upcoming', TRUE),
        ('bat_lv_cancelled', 'crs_lv_1', 'BAT-PY-00', 'Cancelled Cohort', '2027-01-10', '2027-02-28', 'Mon-Fri 7AM IST', 'usr_inst_enr', 'Test Instructor', 'cancelled', FALSE),
        ('bat_lv_other', 'crs_lv_2', 'BAT-ML-01', 'ML Cohort', '2027-01-10', '2027-02-28', 'Mon-Fri 8AM IST', 'usr_inst_enr', 'Test Instructor', 'upcoming', TRUE);
    `);

    // 1. E-Learning enrollment
    await pool.query(`
      INSERT INTO enrollments (id, student_id, course_id, delivery_type, batch_id, source, status)
      VALUES ('enr_el_1', 'usr_stu_enr', 'crs_el_1', 'RECORDED_SELF_PACED', NULL, 'manual_admin', 'active');
    `);
    const elRow = await pool.query(`SELECT delivery_type, batch_id, status FROM enrollments WHERE id = 'enr_el_1'`);
    assert.equal(elRow.rows[0].delivery_type, 'RECORDED_SELF_PACED');
    assert.equal(elRow.rows[0].batch_id, null);

    // 2. Live Training enrollment with batch association
    await pool.query(`
      INSERT INTO enrollments (id, student_id, course_id, delivery_type, batch_id, source, status)
      VALUES ('enr_lv_1', 'usr_stu_enr', 'crs_lv_1', 'LIVE_INSTRUCTOR_LED', 'bat_lv_1', 'manual_admin', 'active');
      INSERT INTO batch_enrollments (id, batch_id, student_id, course_id, status)
      VALUES ('benr_1', 'bat_lv_1', 'usr_stu_enr', 'crs_lv_1', 'active');
    `);
    const lvJoin = await pool.query(`
      SELECT e.delivery_type::text, e.batch_id, b.batch_code, be.status::text AS batch_status
      FROM enrollments e
      JOIN live_batches b ON b.id = e.batch_id
      JOIN batch_enrollments be ON be.batch_id = e.batch_id AND be.student_id = e.student_id
      WHERE e.id = 'enr_lv_1'
    `);
    assert.equal(lvJoin.rows[0].delivery_type, 'LIVE_INSTRUCTOR_LED');
    assert.equal(lvJoin.rows[0].batch_code, 'BAT-PY-01');
    assert.equal(lvJoin.rows[0].batch_status, 'active');

    // 3. Duplicate enrollment protection (unique (student_id, course_id))
    let dupRejected = false;
    try {
      await pool.query(`
        INSERT INTO enrollments (id, student_id, course_id, delivery_type, source, status)
        VALUES ('enr_dup', 'usr_stu_enr', 'crs_el_1', 'RECORDED_SELF_PACED', 'manual_admin', 'active');
      `);
    } catch (err) {
      if (err.code === '23505') dupRejected = true;
    }
    assert.equal(dupRejected, true, 'Duplicate enrollment must be rejected by DB constraint');

    // 4. Revoke behavior for both E-Learning and Live Training
    await pool.query(`UPDATE enrollments SET status = 'suspended' WHERE id IN ('enr_el_1', 'enr_lv_1')`);
    await pool.query(`UPDATE batch_enrollments SET status = 'dropped' WHERE batch_id = 'bat_lv_1' AND student_id = 'usr_stu_enr'`);
    const revEl = await pool.query(`SELECT status::text FROM enrollments WHERE id = 'enr_el_1'`);
    const revLv = await pool.query(`SELECT status::text FROM enrollments WHERE id = 'enr_lv_1'`);
    const revBe = await pool.query(`SELECT status::text FROM batch_enrollments WHERE id = 'benr_1'`);
    assert.equal(revEl.rows[0].status, 'suspended');
    assert.equal(revLv.rows[0].status, 'suspended');
    assert.equal(revBe.rows[0].status, 'dropped');

    // 5. Static validation checks on admin.ts & AdminEnrollmentsClient.tsx
    const adminTs = fs.readFileSync(path.join(process.cwd(), 'src/app/actions/admin.ts'), 'utf8');
    assert.ok(
      adminTs.includes('Selected live batch does not belong to the chosen Live Training course.') &&
        adminTs.includes('Student already has an active enrollment for this course.') &&
        adminTs.includes('Selected live batch is no longer active for enrollment.'),
      'manualEnrollStudentAction must enforce batch ownership, active batch status, and duplicate checks'
    );
    const clientTsx = fs.readFileSync(path.join(process.cwd(), 'src/components/admin/AdminEnrollmentsClient.tsx'), 'utf8');
    assert.ok(
      clientTsx.includes('E-Learning (Self-Paced)') &&
        clientTsx.includes('Live Training (Cohort Batch)') &&
        clientTsx.includes('Batch / Cohort') &&
        clientTsx.includes('All Access Types'),
      'AdminEnrollmentsClient must support Access Type selector, Live Batch selector, and table filters'
    );

    console.log('ALL ADMIN ENROLLMENTS & ACCESS TESTS PASSED.');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('ENROLLMENT TEST FAILED:', err);
  process.exit(1);
});
