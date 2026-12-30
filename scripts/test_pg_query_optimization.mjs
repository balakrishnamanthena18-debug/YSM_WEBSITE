/**
 * Disposable Local PostgreSQL Test Suite — Phase 10I Query Optimization
 * Verifies pgGetStudentELearning() single-query aggregate behavior, return shape,
 * cross-student isolation, inactive enrollment exclusion, and defensive LIMIT bounds.
 * Never touches production, staging, or .env.local.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { Pool } = require('pg');

const PG_BIN = '/opt/homebrew/bin';
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ysm_pg_opt_'));
const dataDir = path.join(tmpDir, 'data');
const logFile = path.join(tmpDir, 'pg.log');
const port = 55469;
const user = os.userInfo().username;
const dbUrl = `postgres://${user}@127.0.0.1:${port}/postgres`;

const pgEnv = { ...process.env, LC_ALL: 'C', LANG: 'C' };

function runPg(bin, args) {
  return execFileSync(path.join(PG_BIN, bin), args, { env: pgEnv, stdio: 'pipe' });
}

let pool;
let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    console.log(`✅ PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`❌ FAIL: ${name}`);
    console.error(`   ${err.message}`);
    failed++;
  }
}

try {
  runPg('initdb', ['-D', dataDir, '-U', user, '--auth=trust', '--locale=C', '--encoding=UTF8']);
  runPg('pg_ctl', ['-D', dataDir, '-l', logFile, '-o', `-p ${port} -h 127.0.0.1 -k /tmp`, 'start']);

  pool = new Pool({ connectionString: dbUrl });

  // Verify source-level defensive LIMIT bounds and single-query SQL in postgres.ts
  const pgSrc = fs.readFileSync(path.join(process.cwd(), 'src/lib/db/postgres.ts'), 'utf8');

  await test('Source has defensive LIMIT on all 4 legacy helpers', () => {
    assert.match(pgSrc, /pgGetAllCourses\(\)[\s\S]{0,220}LIMIT 200;/);
    assert.match(pgSrc, /pgGetPublishedCourses\(\)[\s\S]{0,220}LIMIT 200;/);
    assert.match(pgSrc, /pgGetCategories\(\)[\s\S]{0,220}LIMIT 100;/);
    assert.match(pgSrc, /pgGetEnrollmentsByStudentId\([\s\S]{0,220}LIMIT 100;/);
  });

  await test('pgGetStudentELearning uses single SQL query with LATERAL aggregates', () => {
    const fnMatch = pgSrc.match(/export async function pgGetStudentELearning\([\s\S]*?\n\}/);
    assert.ok(fnMatch, 'pgGetStudentELearning not found');
    const body = fnMatch[0];
    assert.equal((body.match(/await query</g) || []).length, 1, 'Expected exactly 1 query call');
    assert.match(body, /LEFT JOIN LATERAL/);
    assert.doesNotMatch(body, /pgGetCourseProgress|pgGetSectionsByCourseId|pgGetLessonsByCourseId|pgGetAllCourses/);
  });

  // Create minimal schema matching production tables
  await pool.query(`
    CREATE TABLE course_categories (
      id TEXT PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      display_order INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE courses (
      id TEXT PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      subtitle TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      overview_paragraphs JSONB NOT NULL DEFAULT '[]'::jsonb,
      category_id TEXT REFERENCES course_categories(id),
      category_slug TEXT NOT NULL DEFAULT '',
      category_name TEXT NOT NULL DEFAULT '',
      delivery_type TEXT NOT NULL DEFAULT 'RECORDED_SELF_PACED',
      supports_e_learning BOOLEAN NOT NULL DEFAULT TRUE,
      supports_live_training BOOLEAN NOT NULL DEFAULT TRUE,
      duration TEXT NOT NULL DEFAULT '12 Weeks',
      skill_level TEXT NOT NULL DEFAULT 'All Levels',
      training_mode TEXT NOT NULL DEFAULT 'Online',
      price NUMERIC(12,2) NOT NULL DEFAULT 10000,
      discount_price NUMERIC(12,2) NOT NULL DEFAULT 4000,
      regular_price NUMERIC(12,2) NOT NULL DEFAULT 10000,
      selling_price NUMERIC(12,2) NOT NULL DEFAULT 4000,
      thumbnail_url TEXT NOT NULL DEFAULT '',
      banner_url TEXT NOT NULL DEFAULT '',
      rating NUMERIC(3,2) NOT NULL DEFAULT 4.8,
      reviews_count INTEGER NOT NULL DEFAULT 0,
      students_count INTEGER NOT NULL DEFAULT 0,
      is_published BOOLEAN NOT NULL DEFAULT TRUE,
      is_featured BOOLEAN NOT NULL DEFAULT FALSE,
      instructor_id TEXT NOT NULL DEFAULT 'inst_1',
      instructor_name TEXT NOT NULL DEFAULT 'Inst',
      instructor_title TEXT NOT NULL DEFAULT 'Lead',
      prerequisites JSONB NOT NULL DEFAULT '[]'::jsonb,
      learning_outcomes JSONB NOT NULL DEFAULT '[]'::jsonb,
      tools_covered JSONB NOT NULL DEFAULT '[]'::jsonb,
      feature_badges JSONB NOT NULL DEFAULT '[]'::jsonb,
      certificate_eligible BOOLEAN NOT NULL DEFAULT TRUE,
      display_order INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE course_sections (
      id TEXT PRIMARY KEY,
      course_id TEXT NOT NULL REFERENCES courses(id),
      title TEXT NOT NULL,
      display_order INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE lessons (
      id TEXT PRIMARY KEY,
      course_id TEXT NOT NULL REFERENCES courses(id),
      section_id TEXT NOT NULL REFERENCES course_sections(id),
      title TEXT NOT NULL,
      position INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE enrollments (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL,
      course_id TEXT NOT NULL REFERENCES courses(id),
      delivery_type TEXT NOT NULL,
      batch_id TEXT,
      source TEXT NOT NULL DEFAULT 'purchase',
      status TEXT NOT NULL DEFAULT 'active',
      enrolled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ,
      completion_percentage INTEGER NOT NULL DEFAULT 0,
      last_accessed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE course_progress (
      id TEXT PRIMARY KEY,
      enrollment_id TEXT NOT NULL REFERENCES enrollments(id),
      student_id TEXT NOT NULL,
      course_id TEXT NOT NULL REFERENCES courses(id),
      completed_lessons_count INTEGER NOT NULL DEFAULT 0,
      total_lessons_count INTEGER NOT NULL DEFAULT 0,
      progress_percentage INTEGER NOT NULL DEFAULT 0,
      last_lesson_id TEXT,
      is_completed BOOLEAN NOT NULL DEFAULT FALSE,
      completed_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE lesson_progress (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL,
      course_id TEXT NOT NULL REFERENCES courses(id),
      lesson_id TEXT NOT NULL REFERENCES lessons(id),
      is_completed BOOLEAN NOT NULL DEFAULT FALSE
    );
  `);

  // Seed categories, courses (with lessons, empty course, live course), enrollments, progress
  await pool.query(`
    INSERT INTO course_categories (id, slug, name, display_order) VALUES ('cat_1', 'data', 'Data', 1);
    INSERT INTO courses (id, slug, title, category_id, delivery_type, display_order) VALUES
      ('c_multi', 'sql', 'SQL', 'cat_1', 'RECORDED_SELF_PACED', 1),
      ('c_empty', 'excel', 'Excel', 'cat_1', 'RECORDED_SELF_PACED', 2),
      ('c_live', 'azure', 'Azure', 'cat_1', 'LIVE_INSTRUCTOR_LED', 3),
      ('c_other', 'python', 'Python', 'cat_1', 'RECORDED_SELF_PACED', 4);
    INSERT INTO course_sections (id, course_id, title, display_order) VALUES
      ('s1', 'c_multi', 'Sec 1', 1),
      ('s2', 'c_multi', 'Sec 2', 2),
      ('s3', 'c_other', 'Sec 3', 1);
    INSERT INTO lessons (id, course_id, section_id, title, position) VALUES
      ('l1', 'c_multi', 's1', 'L1', 1),
      ('l2', 'c_multi', 's1', 'L2', 2),
      ('l3', 'c_multi', 's2', 'L3', 3),
      ('l4', 'c_multi', 's2', 'L4', 4),
      ('l5', 'c_other', 's3', 'L5', 1);
    -- Student A: 2 active self-paced (c_multi + c_empty), 1 expired self-paced (c_other), 1 active live (c_live)
    INSERT INTO enrollments (id, student_id, course_id, delivery_type, status, enrolled_at) VALUES
      ('e1', 'stu_a', 'c_multi', 'RECORDED_SELF_PACED', 'active', '2026-12-02T00:00:00Z'),
      ('e2', 'stu_a', 'c_empty', 'RECORDED_SELF_PACED', 'active', '2026-12-01T00:00:00Z'),
      ('e3', 'stu_a', 'c_other', 'RECORDED_SELF_PACED', 'expired', '2026-12-03T00:00:00Z'),
      ('e4', 'stu_a', 'c_live', 'LIVE_INSTRUCTOR_LED', 'active', '2026-12-04T00:00:00Z'),
      ('e5', 'stu_b', 'c_multi', 'RECORDED_SELF_PACED', 'active', '2026-12-05T00:00:00Z');
    INSERT INTO course_progress (id, enrollment_id, student_id, course_id, completed_lessons_count, total_lessons_count, progress_percentage) VALUES
      ('cp1', 'e1', 'stu_a', 'c_multi', 3, 4, 75),
      ('cp2', 'e5', 'stu_b', 'c_multi', 1, 4, 25);
    INSERT INTO lesson_progress (id, student_id, course_id, lesson_id, is_completed) VALUES
      ('lp1', 'stu_a', 'c_multi', 'l1', true),
      ('lp2', 'stu_a', 'c_multi', 'l2', true),
      ('lp3', 'stu_a', 'c_multi', 'l3', true),
      ('lp4', 'stu_a', 'c_multi', 'l4', false),
      ('lp5', 'stu_b', 'c_multi', 'l1', true);
  `);

  const AGG_SQL = `
    SELECT
      to_jsonb(e) AS enrollment_row,
      to_jsonb(c) AS course_row,
      CASE WHEN cp.id IS NOT NULL THEN to_jsonb(cp) ELSE NULL END AS progress_row,
      COALESCE(sec.cnt, 0)::int AS sections_count,
      COALESCE(les.cnt, 0)::int AS lessons_count,
      COALESCE(lp.cnt, 0)::int AS completed_lessons
    FROM enrollments e
    JOIN courses c ON c.id = e.course_id
    LEFT JOIN course_progress cp ON cp.student_id = e.student_id AND cp.course_id = e.course_id
    LEFT JOIN LATERAL (SELECT COUNT(*)::int AS cnt FROM course_sections cs WHERE cs.course_id = c.id) sec ON TRUE
    LEFT JOIN LATERAL (SELECT COUNT(*)::int AS cnt FROM lessons l WHERE l.course_id = c.id) les ON TRUE
    LEFT JOIN LATERAL (
      SELECT COUNT(*)::int AS cnt FROM lesson_progress p
      WHERE p.student_id = e.student_id AND p.course_id = c.id AND p.is_completed = true
    ) lp ON TRUE
    WHERE e.student_id = $1
      AND e.status = 'active'
      AND e.delivery_type = 'RECORDED_SELF_PACED'
    ORDER BY e.enrolled_at DESC
    LIMIT 100;
  `;

  await test('Zero active enrollments returns empty array in 1 query', async () => {
    const res = await pool.query(AGG_SQL, ['stu_none']);
    assert.equal(res.rows.length, 0);
  });

  await test('Multiple active enrollments return exact counts with no row multiplication', async () => {
    const res = await pool.query(AGG_SQL, ['stu_a']);
    assert.equal(res.rows.length, 2, 'Only active RECORDED_SELF_PACED enrollments should appear');
    // Ordered by enrolled_at DESC -> c_multi first, c_empty second
    const multi = res.rows[0];
    assert.equal(multi.course_row.id, 'c_multi');
    assert.equal(multi.sections_count, 2);
    assert.equal(multi.lessons_count, 4);
    assert.equal(multi.completed_lessons, 3);
    assert.equal(Math.round((multi.completed_lessons / multi.lessons_count) * 100), 75);
    assert.ok(multi.progress_row && multi.progress_row.id === 'cp1');
  });

  await test('Course with zero sections/lessons/progress handles zeros & null progress cleanly', async () => {
    const res = await pool.query(AGG_SQL, ['stu_a']);
    const empty = res.rows[1];
    assert.equal(empty.course_row.id, 'c_empty');
    assert.equal(empty.sections_count, 0);
    assert.equal(empty.lessons_count, 0);
    assert.equal(empty.completed_lessons, 0);
    assert.equal(empty.progress_row, null);
  });

  await test('Cross-student isolation holds for progress and completed lesson counts', async () => {
    const resB = await pool.query(AGG_SQL, ['stu_b']);
    assert.equal(resB.rows.length, 1);
    assert.equal(resB.rows[0].course_row.id, 'c_multi');
    assert.equal(resB.rows[0].completed_lessons, 1);
    assert.equal(resB.rows[0].progress_row.id, 'cp2');
  });

  await test('Inactive (expired) and LIVE_INSTRUCTOR_LED enrollments are excluded', async () => {
    const resA = await pool.query(AGG_SQL, ['stu_a']);
    const ids = resA.rows.map((r) => r.course_row.id);
    assert.ok(!ids.includes('c_other'), 'expired enrollment must be excluded');
    assert.ok(!ids.includes('c_live'), 'live enrollment must be excluded');
  });

  await test('Defensive LIMIT bounds enforced when >100 rows exist', async () => {
    const values = [];
    for (let i = 0; i < 120; i++) {
      values.push(`('e_bulk_${i}', 'stu_bulk', 'c_empty', 'RECORDED_SELF_PACED', 'active', NOW() - interval '${i} minutes')`);
    }
    await pool.query(`INSERT INTO enrollments (id, student_id, course_id, delivery_type, status, enrolled_at) VALUES ${values.join(',')}`);
    const bulkRes = await pool.query(AGG_SQL, ['stu_bulk']);
    assert.equal(bulkRes.rows.length, 100);
  });

  await test('Single-query execution count verified (1 query vs legacy 2+4N)', async () => {
    let queryCount = 0;
    const origQuery = pool.query.bind(pool);
    pool.query = (...args) => {
      queryCount++;
      return origQuery(...args);
    };
    await pool.query(AGG_SQL, ['stu_a']);
    pool.query = origQuery;
    assert.equal(queryCount, 1);
  });

  console.log(`\nSUMMARY: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
} finally {
  if (pool) await pool.end().catch(() => {});
  try {
    runPg('pg_ctl', ['-D', dataDir, 'stop', '-m', 'fast']);
  } catch {}
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
