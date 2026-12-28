-- ============================================================================
-- YSM INFOTECH LMS — TRANSACTIONAL EMAIL OUTBOX
-- Migration: 20261228000000_email_outbox.sql
--
-- Additive PostgreSQL-backed outbox for reliable, idempotent transactional
-- email delivery across serverless instances without Redis/external queues.
-- Security: credential-bearing emails (activation / email confirmation)
-- store only structured non-sensitive metadata in `template_key` + `payload`
-- and mint single-use tokens at send time, never persisting raw tokens.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.email_outbox (
  id                TEXT PRIMARY KEY,
  event_key         TEXT NOT NULL UNIQUE,
  category          TEXT NOT NULL,
  template_key      TEXT NOT NULL DEFAULT 'raw_non_sensitive',
  payload           JSONB,
  to_email          TEXT NOT NULL,
  subject           TEXT NOT NULL,
  body_html         TEXT,
  body_text         TEXT,
  status            TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'processing', 'sent', 'failed')),
  attempts          INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts      INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts >= 1),
  last_error        TEXT,
  next_retry_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  lease_owner       TEXT,
  lease_expires_at  TIMESTAMPTZ,
  sent_at           TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_email_outbox_credential_templates_no_body
    CHECK (
      template_key NOT IN ('student_invitation', 'student_email_confirmation')
      OR (body_html IS NULL AND body_text IS NULL)
    )
);

-- Index for claiming pending/retryable rows efficiently
CREATE INDEX IF NOT EXISTS idx_email_outbox_status_next_retry
  ON public.email_outbox (status, next_retry_at)
  WHERE status = 'pending';

-- Index for recovering stale processing leases
CREATE INDEX IF NOT EXISTS idx_email_outbox_status_lease_expires
  ON public.email_outbox (status, lease_expires_at)
  WHERE status = 'processing';

-- Strict Row-Level Security: deny all direct client/anon/authenticated access.
-- All reads/writes occur server-side via privileged PostgreSQL pool / service role.
ALTER TABLE public.email_outbox ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.email_outbox FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS email_outbox_deny_all ON public.email_outbox;
CREATE POLICY email_outbox_deny_all
  ON public.email_outbox
  FOR ALL
  USING (FALSE)
  WITH CHECK (FALSE);
