-- =============================================================================
-- YSM INFOTECH LMS — PASSWORD RECOVERY SECURITY HARDENING (MED-01 & MED-02)
-- Migration: 20261219000001_password_recovery_hardening.sql
-- Description:
--   1. Adds auth_rate_limits for atomic, distributed PostgreSQL rate limiting.
--   2. Adds session_version to users for immediate session invalidation on
--      password reset without affecting unrelated user profile updates.
-- =============================================================================

-- MED-01: Distributed Atomic Rate Limiting
CREATE TABLE IF NOT EXISTS auth_rate_limits (
  bucket_key VARCHAR(128) PRIMARY KEY,
  hit_count INTEGER NOT NULL DEFAULT 1,
  window_expires_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_auth_rate_limits_expires_at
  ON auth_rate_limits(window_expires_at);

ALTER TABLE auth_rate_limits ENABLE ROW LEVEL SECURITY;

-- MED-02: Session Invalidation Version Counter
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 1;
