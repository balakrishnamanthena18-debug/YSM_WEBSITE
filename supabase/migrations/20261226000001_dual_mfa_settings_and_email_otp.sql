-- ============================================================================
-- YSM INFOTECH LMS — DUAL MFA SYSTEM (AUTHENTICATOR APP + EMAIL OTP)
-- Migration: 20261226000001_dual_mfa_settings_and_email_otp.sql
--
-- Additive, non-destructive schema migration:
--   1. mfa_policy_settings: Persistent admin-configurable MFA policy toggles.
--   2. mfa_email_otps: Single-use, 5-minute hashed Email OTPs with 60s cooldown.
--
-- Preserves all existing user_sessions, user_mfa, user_mfa_recovery_codes,
-- and mfa_challenges tables and enrollment records.
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.mfa_policy_settings (
  id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id = TRUE),
  mandatory_for_students BOOLEAN NOT NULL DEFAULT TRUE,
  allow_totp BOOLEAN NOT NULL DEFAULT TRUE,
  allow_email_otp BOOLEAN NOT NULL DEFAULT FALSE,
  selection_mode TEXT NOT NULL DEFAULT 'STUDENT_CHOICE'
    CHECK (selection_mode IN ('STUDENT_CHOICE', 'TOTP_ONLY', 'EMAIL_OTP_ONLY')),
  updated_by TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.mfa_policy_settings (
  id, mandatory_for_students, allow_totp, allow_email_otp, selection_mode
)
VALUES (TRUE, TRUE, TRUE, FALSE, 'STUDENT_CHOICE')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.mfa_email_otps (
  id TEXT PRIMARY KEY,
  challenge_id TEXT NOT NULL REFERENCES public.mfa_challenges(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  otp_hash TEXT NOT NULL,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  expires_at TIMESTAMPTZ NOT NULL,
  resend_available_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_mfa_email_otps_user_active
  ON public.mfa_email_otps (user_id, created_at DESC)
  WHERE consumed_at IS NULL;

ALTER TABLE public.mfa_policy_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mfa_email_otps ENABLE ROW LEVEL SECURITY;

COMMIT;
