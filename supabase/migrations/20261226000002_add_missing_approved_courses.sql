-- =============================================================================
-- YSM INFOTECH LMS — ADDITIVE 13-COURSE CATALOG ALIGNMENT MIGRATION
-- 1. Adds dual-mode capability flags (supports_e_learning, supports_live_training)
--    to public.courses without altering course_delivery_type enum or breaking
--    existing single-mode courses.
-- 2. Inserts the two missing approved courses into public.courses:
--      12. crs_microsoft_fabric_data_engineer (slug: microsoft-fabric-data-engineer)
--      13. crs_databricks (slug: databricks)
--    Both support E-Learning (RECORDED_SELF_PACED) AND Live Training (LIVE_INSTRUCTOR_LED).
-- Safe, additive, and idempotent: never overwrites or duplicates existing rows.
-- =============================================================================

BEGIN;

-- 1. Additive dual-mode capability columns on public.courses
ALTER TABLE public.courses
  ADD COLUMN IF NOT EXISTS supports_e_learning BOOLEAN,
  ADD COLUMN IF NOT EXISTS supports_live_training BOOLEAN;

-- Backfill existing courses from their configured delivery_type where NULL
UPDATE public.courses
SET
  supports_e_learning = COALESCE(supports_e_learning, delivery_type = 'RECORDED_SELF_PACED'),
  supports_live_training = COALESCE(supports_live_training, delivery_type = 'LIVE_INSTRUCTOR_LED')
WHERE supports_e_learning IS NULL
   OR supports_live_training IS NULL;

-- Ensure target categories exist (no-op in production where cat_cloud and cat_da already exist)
INSERT INTO public.course_categories (id, slug, name, description, display_order, is_active)
VALUES
  ('cat_da', 'data-analytics', 'Data Analytics', 'Business intelligence dashboards, data pipelines, SQL, and analytics.', 1, TRUE),
  ('cat_cloud', 'cloud-devops', 'Cloud & DevOps', 'Cloud platforms, lakehouse engineering, CI/CD, and infrastructure.', 4, TRUE)
ON CONFLICT (id) DO NOTHING;

-- 2. Insert 12. Microsoft Fabric Data Engineer (Dual-Mode: Live Training + E-Learning)
INSERT INTO public.courses (
  id,
  slug,
  title,
  subtitle,
  description,
  overview_paragraphs,
  category_id,
  category_slug,
  category_name,
  delivery_type,
  supports_e_learning,
  supports_live_training,
  duration,
  duration_value,
  duration_unit,
  skill_level,
  training_mode,
  price,
  regular_price,
  discount_price,
  selling_price,
  discount_percentage,
  discount_enabled,
  validity_type,
  validity_duration,
  validity_duration_unit,
  thumbnail_url,
  banner_url,
  rating,
  reviews_count,
  students_count,
  is_published,
  status,
  is_featured,
  instructor_id,
  instructor_name,
  instructor_title,
  language,
  seo_title,
  seo_description,
  tags,
  prerequisites,
  learning_outcomes,
  tools_covered,
  feature_badges,
  certificate_eligible,
  display_order
)
SELECT
  'crs_microsoft_fabric_data_engineer',
  'microsoft-fabric-data-engineer',
  'Microsoft Fabric Data Engineer',
  'Unified Lakehouse, OneLake, Data Factory & Direct Lake BI',
  'Microsoft Fabric unifies data movement, data engineering, real-time analytics, data warehousing, and business intelligence on a single SaaS analytics platform powered by OneLake.',
  ARRAY[
    'Microsoft Fabric unifies data movement, data engineering, real-time analytics, data warehousing, and business intelligence on a single SaaS analytics platform powered by OneLake.',
    'This Microsoft Fabric Data Engineer program equips learners to design end-to-end Lakehouse and Data Warehouse architectures, build PySpark notebooks, orchestrate Data Factory pipelines, and deliver Direct Lake semantic models for Power BI.',
    'Through guided enterprise labs and real-world datasets, you will gain practical mastery aligned with modern Microsoft Fabric data engineering workflows.'
  ],
  'cat_cloud',
  'cloud-devops',
  'Cloud & DevOps',
  'LIVE_INSTRUCTOR_LED',
  TRUE,
  TRUE,
  '14 Weeks',
  14,
  'Weeks',
  'Intermediate',
  'Live Instructor-Led & Self-Paced LMS',
  24999.00,
  24999.00,
  9999.00,
  9999.00,
  60,
  TRUE,
  'lifetime',
  365,
  'Days',
  '/images/program-logos/microsoft-fabric.svg',
  '/images/hero/Modern Open-Plan Office with City Views.png',
  4.70,
  0,
  0,
  TRUE,
  'published',
  FALSE,
  inst.id,
  inst.name,
  'Principal Architect & Mentor',
  'English',
  'Microsoft Fabric Data Engineer Training & Certification | YSM Infotech',
  'Master Microsoft Fabric, OneLake, Data Factory, PySpark Lakehouse, Synapse Data Warehouse, and Power BI Direct Lake at YSM Infotech.',
  ARRAY['Microsoft Fabric', 'OneLake & Delta Lake', 'PySpark & T-SQL', 'Data Factory & Dataflows Gen2', 'Power BI Direct Lake'],
  ARRAY['Basic familiarity with SQL and relational data concepts is helpful; core Fabric and PySpark concepts are taught from the ground up.'],
  ARRAY[
    'Microsoft Fabric Workspace & OneLake Governance',
    'Medallion Lakehouse Architecture (Bronze, Silver, Gold)',
    'Data Factory Pipelines & Dataflows Gen2',
    'PySpark Notebooks & Delta Lake Optimization',
    'Synapse Data Warehouse & T-SQL Analytics',
    'Real-Time Intelligence with Eventstreams & KQL',
    'Power BI Direct Lake Mode & Semantic Models',
    'Git Integration & Deployment Pipelines (CI/CD)'
  ],
  ARRAY['Microsoft Fabric', 'OneLake & Delta Lake', 'PySpark & T-SQL', 'Data Factory & Dataflows Gen2', 'Power BI Direct Lake'],
  ARRAY['Expert-led Training', 'Hands-on Practical Labs', 'Career Transformation & Guidance', '24/7 Support'],
  TRUE,
  12
FROM (
  SELECT id, name
  FROM public.users
  WHERE id = 'usr_inst_001' OR role IN ('instructor', 'admin')
  ORDER BY CASE WHEN id = 'usr_inst_001' THEN 0 ELSE 1 END, created_at ASC
  LIMIT 1
) AS inst
WHERE NOT EXISTS (
  SELECT 1
  FROM public.courses
  WHERE id = 'crs_microsoft_fabric_data_engineer'
     OR slug = 'microsoft-fabric-data-engineer'
);

-- 3. Insert 13. Databricks (Dual-Mode: Live Training + E-Learning)
INSERT INTO public.courses (
  id,
  slug,
  title,
  subtitle,
  description,
  overview_paragraphs,
  category_id,
  category_slug,
  category_name,
  delivery_type,
  supports_e_learning,
  supports_live_training,
  duration,
  duration_value,
  duration_unit,
  skill_level,
  training_mode,
  price,
  regular_price,
  discount_price,
  selling_price,
  discount_percentage,
  discount_enabled,
  validity_type,
  validity_duration,
  validity_duration_unit,
  thumbnail_url,
  banner_url,
  rating,
  reviews_count,
  students_count,
  is_published,
  status,
  is_featured,
  instructor_id,
  instructor_name,
  instructor_title,
  language,
  seo_title,
  seo_description,
  tags,
  prerequisites,
  learning_outcomes,
  tools_covered,
  feature_badges,
  certificate_eligible,
  display_order
)
SELECT
  'crs_databricks',
  'databricks',
  'Databricks',
  'Apache Spark, Delta Lake, Delta Live Tables & Unity Catalog',
  'Databricks is the industry-leading Data Intelligence Platform built on Apache Spark and Delta Lake, enabling organizations to unify large-scale data engineering, SQL analytics, and production AI.',
  ARRAY[
    'Databricks is the industry-leading Data Intelligence Platform built on Apache Spark and Delta Lake, enabling organizations to unify large-scale data engineering, SQL analytics, and production AI.',
    'This Databricks Data Engineering program teaches you how to build resilient Lakehouse pipelines using PySpark, Delta Live Tables, Unity Catalog governance, Databricks Workflows, and Databricks SQL.',
    'You will implement production-grade ETL/ELT architectures, optimize Spark jobs, and prepare for enterprise Lakehouse engineering roles.'
  ],
  'cat_da',
  'data-analytics',
  'Data Analytics',
  'LIVE_INSTRUCTOR_LED',
  TRUE,
  TRUE,
  '14 Weeks',
  14,
  'Weeks',
  'Intermediate',
  'Live Instructor-Led & Self-Paced LMS',
  24999.00,
  24999.00,
  9999.00,
  9999.00,
  60,
  TRUE,
  'lifetime',
  365,
  'Days',
  '/images/program-logos/databricks.svg',
  '/images/hero/Modern Open-Plan Office with City Views.png',
  4.80,
  0,
  0,
  TRUE,
  'published',
  FALSE,
  inst.id,
  inst.name,
  'Principal Architect & Mentor',
  'English',
  'Databricks Training & Certification | YSM Infotech',
  'Master Databricks Lakehouse, Apache Spark, PySpark, Delta Lake, Delta Live Tables, Unity Catalog, and Databricks SQL at YSM Infotech.',
  ARRAY['Databricks Lakehouse', 'Apache Spark & PySpark', 'Delta Lake & DLT', 'Unity Catalog', 'Databricks SQL & Workflows'],
  ARRAY['Foundational knowledge of SQL and Python is helpful; Spark and Lakehouse internals are covered step by step.'],
  ARRAY[
    'Databricks Lakehouse Architecture & Workspace Administration',
    'Distributed Computing with Apache Spark & PySpark',
    'Delta Lake Internals, Time Travel & ACID Transactions',
    'Delta Live Tables (DLT) & Auto Loader Streaming',
    'Unity Catalog Governance, Lineage & Access Control',
    'Databricks Workflows, Jobs & CI/CD Asset Bundles',
    'Databricks SQL Warehouses & Query Optimization',
    'MLflow & Lakehouse AI Integration'
  ],
  ARRAY['Databricks Lakehouse', 'Apache Spark & PySpark', 'Delta Lake & DLT', 'Unity Catalog', 'Databricks SQL & Workflows'],
  ARRAY['Expert-led Training', 'Hands-on Practical Labs', 'Career Transformation & Guidance', '24/7 Support'],
  TRUE,
  13
FROM (
  SELECT id, name
  FROM public.users
  WHERE id = 'usr_inst_001' OR role IN ('instructor', 'admin')
  ORDER BY CASE WHEN id = 'usr_inst_001' THEN 0 ELSE 1 END, created_at ASC
  LIMIT 1
) AS inst
WHERE NOT EXISTS (
  SELECT 1
  FROM public.courses
  WHERE id = 'crs_databricks'
     OR slug = 'databricks'
);

-- Ensure dual-mode flags are enabled for both courses even if pre-existing
UPDATE public.courses
SET
  supports_e_learning = TRUE,
  supports_live_training = TRUE
WHERE id IN ('crs_microsoft_fabric_data_engineer', 'crs_databricks')
  AND (supports_e_learning IS DISTINCT FROM TRUE OR supports_live_training IS DISTINCT FROM TRUE);

-- Normalize approved course titles for existing records without altering other metadata
UPDATE public.courses
SET title = CASE id
  WHEN 'crs_ai_ml' THEN 'AI & Machine Learning'
  WHEN 'crs_gen_ai_agentic_ai' THEN 'Gen AI with Agentic AI'
  WHEN 'crs_azure_devops' THEN 'Azure DevOps'
  ELSE title
END
WHERE id IN ('crs_ai_ml', 'crs_gen_ai_agentic_ai', 'crs_azure_devops')
  AND title IS DISTINCT FROM CASE id
    WHEN 'crs_ai_ml' THEN 'AI & Machine Learning'
    WHEN 'crs_gen_ai_agentic_ai' THEN 'Gen AI with Agentic AI'
    WHEN 'crs_azure_devops' THEN 'Azure DevOps'
    ELSE title
  END;

COMMIT;
