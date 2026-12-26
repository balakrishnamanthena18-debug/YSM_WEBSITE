-- YSM Infotech LMS — Additive Certificate Lifecycle Hardening Migration
-- Target: zktbvxkgupuqgunryvqg (DO NOT APPLY WITHOUT OWNER APPROVAL)
-- Extends public.certificates from 20261224000000_admin_certificates_and_announcements.sql

BEGIN;

ALTER TABLE public.certificates
  ADD COLUMN IF NOT EXISTS enrollment_id VARCHAR(64) REFERENCES public.enrollments(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS issuance_mode VARCHAR(16) NOT NULL DEFAULT 'LEGACY',
  ADD COLUMN IF NOT EXISTS manual_override_reason TEXT,
  ADD COLUMN IF NOT EXISTS reissued_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reissued_by VARCHAR(64) REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reissued_from_certificate_id VARCHAR(64) REFERENCES public.certificates(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE public.certificates
  ALTER COLUMN issuance_mode SET DEFAULT 'AUTOMATIC';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'certificates_issuance_mode_check'
      AND conrelid = 'public.certificates'::regclass
  ) THEN
    ALTER TABLE public.certificates
      ADD CONSTRAINT certificates_issuance_mode_check
      CHECK (issuance_mode IN ('AUTOMATIC', 'MANUAL', 'LEGACY'));
  END IF;
END $$;

-- Allow revoked certificate rows to remain as historical audit records while
-- enforcing at most one active ('issued') certificate per (student_id, course_id).
ALTER TABLE public.certificates
  DROP CONSTRAINT IF EXISTS certificates_student_id_course_id_key;

CREATE UNIQUE INDEX IF NOT EXISTS uq_certificates_active_student_course
  ON public.certificates(student_id, course_id)
  WHERE status = 'issued';

CREATE INDEX IF NOT EXISTS idx_certificates_enrollment_id
  ON public.certificates(enrollment_id);

CREATE INDEX IF NOT EXISTS idx_certificates_status
  ON public.certificates(status);

ALTER TABLE public.certificates ENABLE ROW LEVEL SECURITY;

COMMIT;
