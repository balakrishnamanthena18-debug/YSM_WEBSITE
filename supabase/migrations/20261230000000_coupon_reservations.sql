-- =============================================================================
-- YSM INFOTECH LMS — COUPON RESERVATION & PAYMENT RECONCILIATION ARCHITECTURE
-- Migration: 20261230000000_coupon_reservations.sql
-- Status: LOCAL ONLY — DO NOT APPLY TO PRODUCTION OR STAGING WITHOUT APPROVAL
-- =============================================================================
-- Design decisions:
--   1. Existing public.coupons.usage_count remains the single authoritative
--      count of committed redemptions (never double-counted with consumed rows).
--   2. Active holds (status='reserved' AND expires_at > NOW()) are counted
--      separately under a FOR UPDATE lock on the public.coupons row.
--   3. Default reservation TTL: 20 minutes (admin-configurable 5..60).
--   4. Per-student limit: nullable INTEGER (admin-configurable; NULL=unlimited).
--   5. Full refund restores usage ONCE; partial refund does NOT by default.
--   6. Cumulative partial refunds reaching captured amount trigger full
--      restoration exactly once.
--   7. Automatic refunds on captured-payment conflicts are DISABLED; conflicts
--      are durably persisted for explicit admin review.
-- =============================================================================

ALTER TABLE public.coupons
  ADD COLUMN IF NOT EXISTS max_uses_per_user INTEGER NULL
    CHECK (max_uses_per_user IS NULL OR max_uses_per_user >= 1),
  ADD COLUMN IF NOT EXISTS reservation_ttl_minutes INTEGER NOT NULL DEFAULT 20
    CHECK (reservation_ttl_minutes BETWEEN 5 AND 60),
  ADD COLUMN IF NOT EXISTS restore_on_full_refund BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS restore_on_partial_refund BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS public.coupon_reservations (
  id                  TEXT PRIMARY KEY,
  coupon_id           TEXT NOT NULL REFERENCES public.coupons(id) ON DELETE RESTRICT,
  order_id            TEXT NOT NULL UNIQUE REFERENCES public.orders(id) ON DELETE RESTRICT,
  user_id             TEXT NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  coupon_code         TEXT NOT NULL,
  discount_amount     NUMERIC(10, 2) NOT NULL CHECK (discount_amount >= 0),
  status              TEXT NOT NULL CHECK (
                        status IN (
                          'reserved',
                          'consumed',
                          'released',
                          'expired',
                          'restored',
                          'conflict_captured'
                        )
                      ),
  expires_at          TIMESTAMPTZ NOT NULL,
  consumed_at         TIMESTAMPTZ NULL,
  released_at         TIMESTAMPTZ NULL,
  expired_at          TIMESTAMPTZ NULL,
  restored_at         TIMESTAMPTZ NULL,
  restored_refund_id  TEXT NULL UNIQUE REFERENCES public.refunds(id) ON DELETE SET NULL,
  conflict_reason     TEXT NULL,
  resolved_by_admin   TEXT NULL REFERENCES public.users(id) ON DELETE SET NULL,
  resolved_at         TIMESTAMPTZ NULL,
  resolution_note     TEXT NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Durable reconciliation exceptions table for any captured payment requiring
-- admin review (expired reservation, exhausted coupon capacity, enrollment failure).
CREATE TABLE IF NOT EXISTS public.payment_reconciliation_exceptions (
  id                  TEXT PRIMARY KEY,
  order_id            TEXT NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  razorpay_order_id   TEXT NULL,
  razorpay_payment_id TEXT NULL,
  exception_type      TEXT NOT NULL CHECK (
                        exception_type IN (
                          'coupon_capacity_exhausted',
                          'reservation_expired_conflict',
                          'enrollment_activation_failed'
                        )
                      ),
  status              TEXT NOT NULL DEFAULT 'open' CHECK (
                        status IN ('open', 'fulfilled_by_admin', 'refund_approved', 'dismissed')
                      ),
  details             TEXT NOT NULL,
  resolved_by_admin   TEXT NULL REFERENCES public.users(id) ON DELETE SET NULL,
  resolution_note     TEXT NULL,
  resolved_at         TIMESTAMPTZ NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_pay_recon_unique_open
  ON public.payment_reconciliation_exceptions (order_id, exception_type)
  WHERE status = 'open';

CREATE INDEX IF NOT EXISTS idx_coupon_res_active_holds
  ON public.coupon_reservations (coupon_id, expires_at)
  WHERE status = 'reserved';

CREATE INDEX IF NOT EXISTS idx_coupon_res_user_active
  ON public.coupon_reservations (coupon_id, user_id, status, expires_at)
  WHERE status IN ('reserved', 'consumed');

CREATE INDEX IF NOT EXISTS idx_coupon_res_expiry_sweep
  ON public.coupon_reservations (expires_at)
  WHERE status = 'reserved';

CREATE INDEX IF NOT EXISTS idx_coupon_res_conflicts
  ON public.coupon_reservations (status, updated_at DESC)
  WHERE status = 'conflict_captured';

-- RLS: Default deny-all for client roles; server-side pg role manages transactions.
ALTER TABLE public.coupon_reservations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.coupon_reservations FROM PUBLIC, anon, authenticated;

ALTER TABLE public.payment_reconciliation_exceptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.payment_reconciliation_exceptions FROM PUBLIC, anon, authenticated;
