-- =============================================================================
-- YSM INFOTECH LMS — APPROVED PERFORMANCE INDEXES (PHASE 10K)
-- =============================================================================
-- Migration: 20261230000001_performance_indexes.sql
-- Status:    PREPARED LOCALLY ONLY — NOT APPLIED TO STAGING OR PRODUCTION
--
-- IMPORTANT — TRANSACTION & RUNNER COMPATIBILITY:
--   PostgreSQL forbids CREATE INDEX CONCURRENTLY inside a transaction block
--   (ERROR 25001: CREATE INDEX CONCURRENTLY cannot run inside a transaction block).
--
--   * Do NOT run this file inside BEGIN ... COMMIT.
--   * Do NOT run this file with `supabase db push` if your Supabase CLI wraps
--     migrations in an implicit transaction.
--   * Execute each statement directly via `psql` in autocommit mode (without
--     --single-transaction) OR run each statement individually in the Supabase
--     SQL Editor AFTER running the duplicate-email preflight below.
--
-- DO NOT DROP EXISTING INDEXES OR MODIFY EXISTING USER RECORDS HERE.
-- All existing constraints, tables, and RLS policies remain unchanged.
--
-- =============================================================================
-- MANDATORY READ-ONLY PREFLIGHT (run BEFORE Index 1):
-- =============================================================================
--   SELECT LOWER(email) AS normalized_email, COUNT(*) AS duplicate_count
--   FROM public.users
--   GROUP BY LOWER(email)
--   HAVING COUNT(*) > 1;
--
--   Expected result: 0 rows.
--   If any rows are returned, STOP and resolve duplicates manually with owner
--   approval before creating idx_users_email_lower.
--
-- =============================================================================
-- ROLLBACK INSTRUCTIONS (run in autocommit mode, outside a transaction):
-- =============================================================================
--   DROP INDEX CONCURRENTLY IF EXISTS public.idx_enrollments_student_status_enrolled;
--   DROP INDEX CONCURRENTLY IF EXISTS public.idx_lesson_progress_student_course_done;
--   DROP INDEX CONCURRENTLY IF EXISTS public.idx_users_email_lower;
-- =============================================================================

-- 1. Functional unique index for case-insensitive email lookups
--    Supports: pgFindUserByEmail() and active-user lookup by LOWER(email)
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS idx_users_email_lower
  ON public.users (LOWER(email));

-- 2. Partial composite index for completed lesson counts
--    Supports: pgGetStudentELearning(), course-lifecycle.ts, and progress dashboards
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_lesson_progress_student_course_done
  ON public.lesson_progress (student_id, course_id)
  WHERE is_completed = TRUE;

-- 3. Composite index for active student enrollment lookup & ordering
--    Supports: pgGetEnrollmentsByStudentId() and pgGetStudentELearning()
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_enrollments_student_status_enrolled
  ON public.enrollments (student_id, status, enrolled_at DESC);
