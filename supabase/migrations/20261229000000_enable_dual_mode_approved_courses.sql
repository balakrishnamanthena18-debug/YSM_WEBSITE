-- =============================================================================
-- YSM INFOTECH LMS — ENABLE DUAL-MODE (E-LEARNING + LIVE TRAINING)
-- Migration: 20261229000000_enable_dual_mode_approved_courses.sql
--
-- Additive, idempotent migration enabling both E-Learning (RECORDED_SELF_PACED)
-- and Live Training (LIVE_INSTRUCTOR_LED) capability flags for all 13 approved
-- YSM Infotech courses ONLY.
--
-- Preserves:
-- - All existing course IDs, slugs, titles, delivery_type enum values, and metadata.
-- - Archived/non-approved courses (e.g., crs_business_analyst_ai) untouched.
-- - All existing enrollments, course progress, payments, certificates, and live batches.
-- =============================================================================

BEGIN;

ALTER TABLE public.courses
  ADD COLUMN IF NOT EXISTS supports_e_learning BOOLEAN,
  ADD COLUMN IF NOT EXISTS supports_live_training BOOLEAN;

UPDATE public.courses
SET
  supports_e_learning = TRUE,
  supports_live_training = TRUE,
  updated_at = NOW()
WHERE id IN (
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
  'crs_databricks'
)
AND (
  supports_e_learning IS DISTINCT FROM TRUE
  OR supports_live_training IS DISTINCT FROM TRUE
);

COMMIT;
