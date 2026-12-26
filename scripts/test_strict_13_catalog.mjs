import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';

const EXPECTED_TITLES = [
  'Advanced Excel with AI',
  'SQL',
  'Power BI with AI',
  'Tableau',
  'Data Analytics with Gen AI',
  'Python for AI',
  'AI & Machine Learning',
  'Data Science with Gen AI',
  'AI Engineer',
  'Gen AI with Agentic AI',
  'Azure DevOps',
  'Microsoft Fabric Data Engineer',
  'Databricks',
];

async function runStaticChecks() {
  const approvedFile = fs.readFileSync(
    path.join(process.cwd(), 'src/lib/catalog/approved-courses.ts'),
    'utf8'
  );
  const programsFile = fs.readFileSync(
    path.join(process.cwd(), 'src/data/programs.ts'),
    'utf8'
  );
  const elearningFile = fs.readFileSync(
    path.join(process.cwd(), 'src/data/elearning-page.ts'),
    'utf8'
  );
  const detailedIndexFile = fs.readFileSync(
    path.join(process.cwd(), 'src/data/courses/index.ts'),
    'utf8'
  );

  // Verify exact order of expected titles in approved-courses.ts
  let lastIdx = -1;
  for (const title of EXPECTED_TITLES) {
    const idx = approvedFile.indexOf(`title: '${title}'`);
    assert.ok(idx > lastIdx, `approved-courses.ts missing or out-of-order title: ${title}`);
    lastIdx = idx;
  }

  // Verify exact order of expected titles in programs.ts (Navbar + Homepage)
  lastIdx = -1;
  for (const title of EXPECTED_TITLES) {
    const idx = programsFile.indexOf(`title: '${title}'`);
    assert.ok(idx > lastIdx, `programs.ts missing or out-of-order title: ${title}`);
    lastIdx = idx;
  }
  assert.equal(programsFile.includes('Business Analyst'), false, 'programs.ts must not contain Business Analyst');

  // Verify exact order of expected titles in elearning-page.ts
  lastIdx = -1;
  for (const title of EXPECTED_TITLES) {
    const idx = elearningFile.indexOf(`title: '${title}'`);
    assert.ok(idx > lastIdx, `elearning-page.ts missing or out-of-order title: ${title}`);
    lastIdx = idx;
  }
  assert.equal(
    elearningFile.includes('business-analyst-ai'),
    false,
    'elearning-page.ts must not contain business-analyst-ai'
  );

  // Verify ALL_DETAILED_COURSES order has pythonForAiCourse before aiMachineLearningCourse
  const pyIdx = detailedIndexFile.indexOf('pythonForAiCourse,', detailedIndexFile.indexOf('ALL_DETAILED_COURSES'));
  const aimlIdx = detailedIndexFile.indexOf('aiMachineLearningCourse,', detailedIndexFile.indexOf('ALL_DETAILED_COURSES'));
  assert.ok(pyIdx > 0 && aimlIdx > pyIdx, 'ALL_DETAILED_COURSES must order pythonForAiCourse before aiMachineLearningCourse');

  // Verify admin enrollments page and dashboard queries use filterAndOrderApprovedCourses
  const enrollmentsPage = fs.readFileSync(
    path.join(process.cwd(), 'src/app/admin/enrollments/page.tsx'),
    'utf8'
  );
  assert.ok(enrollmentsPage.includes('filterAndOrderApprovedCourses'));

  const dashboardQueries = fs.readFileSync(
    path.join(process.cwd(), 'src/lib/learning/dashboard-queries.ts'),
    'utf8'
  );
  assert.ok(dashboardQueries.includes('filterAndOrderApprovedCourses'));
}

async function runPostgresChecks() {
  const dbUrl = process.env.LOCAL_TEST_DATABASE_URL;
  if (!dbUrl) {
    throw new Error('LOCAL_TEST_DATABASE_URL is required');
  }
  const parsed = new URL(dbUrl);
  assert.ok(
    ['localhost', '127.0.0.1', '::1'].includes(parsed.hostname),
    `Refusing non-local database host: ${parsed.hostname}`
  );

  const pool = new Pool({ connectionString: dbUrl });
  try {
    await pool.query(`
      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS TEXT LANGUAGE SQL STABLE AS $$ SELECT NULL::TEXT $$;
      CREATE OR REPLACE FUNCTION auth.role() RETURNS TEXT LANGUAGE SQL STABLE AS $$ SELECT 'service_role'::TEXT $$;
    `);
    const schemaSql = fs.readFileSync(
      path.join(process.cwd(), 'supabase/migrations/20261127000000_ysm_lms_production_schema.sql'),
      'utf8'
    );
    await pool.query(schemaSql);

    await pool.query(`
      INSERT INTO users (id, email, password_hash, salt, name, role, is_active)
      VALUES
        ('usr_stu_cat', 'stu.cat@example.test', 'h', 's', 'Catalog Student', 'student', TRUE),
        ('usr_inst_cat', 'inst.cat@example.test', 'h', 's', 'Catalog Instructor', 'instructor', TRUE);

      INSERT INTO course_categories (id, name, slug)
      VALUES ('cat_1', 'Data & AI', 'data-ai');

      INSERT INTO courses (id, slug, title, description, category_id, category_slug, category_name, delivery_type, duration, training_mode, thumbnail_url, banner_url, instructor_id, instructor_name, is_published, status, display_order)
      VALUES
        ('crs_advanced_excel_with_ai', 'advanced-excel-with-ai', 'Advanced Excel with AI', 'd', 'cat_1', 'data-ai', 'Data & AI', 'RECORDED_SELF_PACED', '6 Weeks', 'Self-Paced', '/t.png', '/b.png', 'usr_inst_cat', 'Inst', TRUE, 'published', 1),
        ('crs_sql', 'sql', 'SQL', 'd', 'cat_1', 'data-ai', 'Data & AI', 'LIVE_INSTRUCTOR_LED', '6 Weeks', 'Live', '/t.png', '/b.png', 'usr_inst_cat', 'Inst', TRUE, 'published', 2),
        ('crs_power_bi_with_ai', 'power-bi-with-ai', 'Power BI with AI', 'd', 'cat_1', 'data-ai', 'Data & AI', 'RECORDED_SELF_PACED', '6 Weeks', 'Self-Paced', '/t.png', '/b.png', 'usr_inst_cat', 'Inst', TRUE, 'published', 3),
        ('crs_tableau', 'tableau', 'Tableau', 'd', 'cat_1', 'data-ai', 'Data & AI', 'RECORDED_SELF_PACED', '6 Weeks', 'Self-Paced', '/t.png', '/b.png', 'usr_inst_cat', 'Inst', TRUE, 'published', 4),
        ('crs_data_analytics_gen_ai', 'data-analytics-gen-ai', 'Data Analytics with Gen AI', 'd', 'cat_1', 'data-ai', 'Data & AI', 'RECORDED_SELF_PACED', '8 Weeks', 'Self-Paced', '/t.png', '/b.png', 'usr_inst_cat', 'Inst', TRUE, 'published', 5),
        ('crs_ai_ml', 'ai-ml', 'AI & ML', 'd', 'cat_1', 'data-ai', 'Data & AI', 'LIVE_INSTRUCTOR_LED', '12 Weeks', 'Live', '/t.png', '/b.png', 'usr_inst_cat', 'Inst', TRUE, 'published', 6),
        ('crs_python_for_ai', 'python-for-ai', 'Python for AI', 'd', 'cat_1', 'data-ai', 'Data & AI', 'RECORDED_SELF_PACED', '8 Weeks', 'Self-Paced', '/t.png', '/b.png', 'usr_inst_cat', 'Inst', TRUE, 'published', 7),
        ('crs_data_science_with_gen_ai', 'data-science-with-gen-ai', 'Data Science with Gen AI', 'd', 'cat_1', 'data-ai', 'Data & AI', 'LIVE_INSTRUCTOR_LED', '12 Weeks', 'Live', '/t.png', '/b.png', 'usr_inst_cat', 'Inst', TRUE, 'published', 8),
        ('crs_ai_engineer', 'ai-engineer', 'AI Engineer', 'd', 'cat_1', 'data-ai', 'Data & AI', 'LIVE_INSTRUCTOR_LED', '12 Weeks', 'Live', '/t.png', '/b.png', 'usr_inst_cat', 'Inst', TRUE, 'published', 9),
        ('crs_gen_ai_agentic_ai', 'gen-ai-agentic-ai', 'Gen AI & Agentic AI', 'd', 'cat_1', 'data-ai', 'Data & AI', 'LIVE_INSTRUCTOR_LED', '10 Weeks', 'Live', '/t.png', '/b.png', 'usr_inst_cat', 'Inst', TRUE, 'published', 10),
        ('crs_azure_devops', 'azure-devops', 'Azure Devops', 'd', 'cat_1', 'data-ai', 'Data & AI', 'LIVE_INSTRUCTOR_LED', '10 Weeks', 'Live', '/t.png', '/b.png', 'usr_inst_cat', 'Inst', TRUE, 'published', 11),
        ('crs_business_analyst_ai', 'business-analyst-ai', 'Business Analyst-AI', 'd', 'cat_1', 'data-ai', 'Data & AI', 'LIVE_INSTRUCTOR_LED', '8 Weeks', 'Live', '/t.png', '/b.png', 'usr_inst_cat', 'Inst', TRUE, 'published', 12),
        ('crs_future_unapproved', 'future-unapproved', 'Future Internal Course', 'd', 'cat_1', 'data-ai', 'Data & AI', 'RECORDED_SELF_PACED', '4 Weeks', 'Self-Paced', '/t.png', '/b.png', 'usr_inst_cat', 'Inst', TRUE, 'published', 13);

      INSERT INTO enrollments (id, student_id, course_id, delivery_type, source, status)
      VALUES ('enr_hist_ba', 'usr_stu_cat', 'crs_business_analyst_ai', 'LIVE_INSTRUCTOR_LED', 'purchase', 'active');

      INSERT INTO live_batches (id, course_id, batch_code, title, start_date, end_date, schedule_description, instructor_id, instructor_name, status, is_published)
      VALUES ('bat_sql_1', 'crs_sql', 'BAT-SQL-01', 'SQL Morning Cohort', '2027-01-15', '2027-02-28', 'Mon-Fri 7AM IST', 'usr_inst_cat', 'Inst', 'upcoming', TRUE);
    `);

    // Apply additive 13-course migration twice to prove idempotency
    const migrationSql = fs.readFileSync(
      path.join(process.cwd(), 'supabase/migrations/20261226000002_add_missing_approved_courses.sql'),
      'utf8'
    );
    await pool.query(migrationSql);
    await pool.query(migrationSql);

    const dbRows = await pool.query(`SELECT id, slug, title, category_id, delivery_type::text, supports_e_learning, supports_live_training, is_published, status::text, display_order FROM courses WHERE is_published = true ORDER BY display_order ASC`);
    assert.equal(dbRows.rows.length, 15, 'Raw DB has 13 approved + 2 unapproved (no duplicates on re-run)');

    const expectedIds = [
      'crs_advanced_excel_with_ai',
      'crs_sql',
      'crs_power_bi_with_ai',
      'crs_tableau',
      'crs_data_analytics_gen_ai',
      'crs_python_for_ai',
      'crs_ai_ml',
      'crs_data_science_with_gen_ai',
      'crs_ai_engineer',
      'crs_gen_ai_agentic_ai',
      'crs_azure_devops',
      'crs_microsoft_fabric_data_engineer',
      'crs_databricks',
    ];
    const rowById = new Map(dbRows.rows.map((r) => [r.id, r]));
    for (const id of expectedIds) {
      assert.ok(rowById.has(id), `Missing approved course ID in DB: ${id}`);
    }

    const fabric = rowById.get('crs_microsoft_fabric_data_engineer');
    assert.equal(fabric.slug, 'microsoft-fabric-data-engineer');
    assert.equal(fabric.title, 'Microsoft Fabric Data Engineer');
    assert.equal(fabric.category_id, 'cat_cloud');
    assert.equal(fabric.delivery_type, 'LIVE_INSTRUCTOR_LED');
    assert.equal(fabric.supports_e_learning, true);
    assert.equal(fabric.supports_live_training, true);
    assert.equal(fabric.is_published, true);
    assert.equal(fabric.status, 'published');
    assert.equal(fabric.display_order, 12);

    const databricks = rowById.get('crs_databricks');
    assert.equal(databricks.slug, 'databricks');
    assert.equal(databricks.title, 'Databricks');
    assert.equal(databricks.category_id, 'cat_da');
    assert.equal(databricks.delivery_type, 'LIVE_INSTRUCTOR_LED');
    assert.equal(databricks.supports_e_learning, true);
    assert.equal(databricks.supports_live_training, true);
    assert.equal(databricks.is_published, true);
    assert.equal(databricks.status, 'published');
    assert.equal(databricks.display_order, 13);

    // Normalized titles for existing approved courses, while Business Analyst-AI is preserved untouched
    assert.equal(rowById.get('crs_ai_ml').title, 'AI & Machine Learning');
    assert.equal(rowById.get('crs_gen_ai_agentic_ai').title, 'Gen AI with Agentic AI');
    assert.equal(rowById.get('crs_azure_devops').title, 'Azure DevOps');
    assert.equal(rowById.get('crs_business_analyst_ai').title, 'Business Analyst-AI');

    // Existing single-mode courses keep single-mode capability flags
    const sqlCourse = rowById.get('crs_sql');
    assert.equal(sqlCourse.supports_e_learning, false);
    assert.equal(sqlCourse.supports_live_training, true);
    const excelCourse = rowById.get('crs_advanced_excel_with_ai');
    assert.equal(excelCourse.supports_e_learning, true);
    assert.equal(excelCourse.supports_live_training, false);

    // Dual-mode enrollment test: Student 1 via E-Learning, Student 2 via Live Training batch
    await pool.query(`
      INSERT INTO users (id, email, password_hash, salt, name, role, is_active)
      VALUES ('usr_stu_cat_2', 'stu.cat2@example.test', 'h', 's', 'Catalog Student 2', 'student', TRUE);

      INSERT INTO live_batches (id, course_id, batch_code, title, start_date, end_date, schedule_description, instructor_id, instructor_name, status, is_published)
      VALUES ('bat_db_1', 'crs_databricks', 'BAT-DB-01', 'Databricks Cohort 1', '2027-01-20', '2027-03-10', 'Sat-Sun 9AM IST', 'usr_inst_cat', 'Inst', 'upcoming', TRUE);

      INSERT INTO enrollments (id, student_id, course_id, delivery_type, batch_id, source, status)
      VALUES
        ('enr_db_el', 'usr_stu_cat', 'crs_databricks', 'RECORDED_SELF_PACED', NULL, 'manual_admin', 'active'),
        ('enr_db_live', 'usr_stu_cat_2', 'crs_databricks', 'LIVE_INSTRUCTOR_LED', 'bat_db_1', 'manual_admin', 'active');

      INSERT INTO batch_enrollments (id, batch_id, student_id, course_id, status)
      VALUES ('benr_db_1', 'bat_db_1', 'usr_stu_cat_2', 'crs_databricks', 'active');
    `);

    const dualEnr = await pool.query(`
      SELECT id, delivery_type::text, batch_id FROM enrollments WHERE course_id = 'crs_databricks' ORDER BY id ASC
    `);
    assert.equal(dualEnr.rows.length, 2);
    assert.equal(dualEnr.rows[0].delivery_type, 'RECORDED_SELF_PACED');
    assert.equal(dualEnr.rows[0].batch_id, null);
    assert.equal(dualEnr.rows[1].delivery_type, 'LIVE_INSTRUCTOR_LED');
    assert.equal(dualEnr.rows[1].batch_id, 'bat_db_1');

    // Historical enrollment and live batch remain intact
    const enr = await pool.query(`SELECT id, course_id, status FROM enrollments WHERE id = 'enr_hist_ba'`);
    assert.equal(enr.rows[0].status, 'active');

    const batch = await pool.query(`SELECT id, course_id FROM live_batches WHERE id = 'bat_sql_1'`);
    assert.equal(batch.rows[0].course_id, 'crs_sql');
  } finally {
    await pool.end();
  }
}

await runStaticChecks();
await runPostgresChecks();
console.log('ALL STRICT 13-COURSE CATALOG ALIGNMENT TESTS PASSED.');
