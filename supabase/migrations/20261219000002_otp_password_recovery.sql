-- =============================================================================
-- YSM INFOTECH LMS — 6-DIGIT OTP PASSWORD RECOVERY MIGRATION
-- Migration: 20261219000002_otp_password_recovery.sql
-- Description:
--   1. Adds failed_attempts and max_attempts to password_reset_tokens to
--      enforce per-OTP brute-force lockout inside atomic DB transactions.
--   2. Invalidates any legacy unconsumed link-based reset tokens so old
--      reset links are no longer accepted once OTP recovery is active.
-- =============================================================================

ALTER TABLE password_reset_tokens
  ADD COLUMN IF NOT EXISTS failed_attempts INTEGER NOT NULL DEFAULT 0;

ALTER TABLE password_reset_tokens
  ADD COLUMN IF NOT EXISTS max_attempts INTEGER NOT NULL DEFAULT 5;

UPDATE password_reset_tokens
SET used_at = NOW()
WHERE used_at IS NULL;
