-- ============================================================================
-- YSM INFOTECH LMS — SINGLE ACTIVE SESSION & MANDATORY TOTP MFA MIGRATION
-- Migration: 20261226000000_single_session_and_mfa.sql
--
-- Additive, non-destructive schema migration:
--   1. user_sessions: Database-backed single-active-session tracking & revocation.
--   2. user_mfa: Encrypted RFC 6238 TOTP secret & replay-prevention state.
--   3. user_mfa_recovery_codes: Single-use hashed recovery codes.
--   4. mfa_challenges: Short-lived pre-auth MFA verification/enrollment challenges.
--
-- Rollback:
--   DROP TABLE IF EXISTS mfa_challenges, user_mfa_recovery_codes, user_mfa, user_sessions CASCADE;
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.user_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  session_token_hash TEXT NOT NULL UNIQUE,
  enforce_single_session BOOLEAN NOT NULL DEFAULT TRUE,
  device_label TEXT,
  user_agent TEXT,
  ip_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  revoke_reason TEXT CHECK (
    revoke_reason IS NULL OR revoke_reason IN (
      'LOGOUT',
      'REPLACED_BY_NEW_LOGIN',
      'PASSWORD_RESET',
      'ADMIN_REVOKED',
      'ACCOUNT_DEACTIVATED',
      'MFA_CHANGED'
    )
  )
);

-- Guarantees at the database level that at most one active single-session row exists per student
CREATE UNIQUE INDEX IF NOT EXISTS idx_user_sessions_one_active
  ON public.user_sessions (user_id)
  WHERE revoked_at IS NULL AND enforce_single_session = TRUE;

CREATE INDEX IF NOT EXISTS idx_user_sessions_user_created
  ON public.user_sessions (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_sessions_expires_at
  ON public.user_sessions (expires_at)
  WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS public.user_mfa (
  user_id TEXT PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  totp_secret_encrypted TEXT NOT NULL,
  is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  enrolled_at TIMESTAMPTZ,
  last_verified_at TIMESTAMPTZ,
  last_used_step BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.user_mfa_recovery_codes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_mfa_recovery_active
  ON public.user_mfa_recovery_codes (user_id)
  WHERE used_at IS NULL;

CREATE TABLE IF NOT EXISTS public.mfa_challenges (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  challenge_token_hash TEXT NOT NULL UNIQUE,
  purpose TEXT NOT NULL CHECK (purpose IN ('LOGIN_VERIFY', 'LOGIN_ENROLL', 'MFA_RESET')),
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_mfa_challenges_user_active
  ON public.mfa_challenges (user_id, expires_at DESC)
  WHERE consumed_at IS NULL;

ALTER TABLE public.user_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_mfa ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_mfa_recovery_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mfa_challenges ENABLE ROW LEVEL SECURITY;

COMMIT;
