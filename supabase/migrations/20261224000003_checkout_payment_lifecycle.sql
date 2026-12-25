-- YSM Infotech LMS — Additive Migration for Checkout, Payment Attempts, Webhooks & Support
-- Target: zktbvxkgupuqgunryvqg (DO NOT APPLY WITHOUT OWNER APPROVAL)

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(128);

CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_idempotency_key
  ON public.orders(idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_razorpay_payment_id_unique
  ON public.payments(razorpay_payment_id)
  WHERE razorpay_payment_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.order_items (
  id VARCHAR(64) PRIMARY KEY,
  order_id VARCHAR(64) NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  course_id VARCHAR(64) NOT NULL REFERENCES public.courses(id) ON DELETE RESTRICT,
  course_title VARCHAR(255) NOT NULL,
  delivery_type VARCHAR(32) NOT NULL,
  unit_price NUMERIC(10,2) NOT NULL CHECK (unit_price >= 0),
  discount_amount NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  final_price NUMERIC(10,2) NOT NULL CHECK (final_price >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (order_id, course_id)
);

CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON public.order_items(order_id);
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.payment_attempts (
  id VARCHAR(64) PRIMARY KEY,
  order_id VARCHAR(64) NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  user_id VARCHAR(64) NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  attempt_number INTEGER NOT NULL CHECK (attempt_number >= 1),
  idempotency_key VARCHAR(128) UNIQUE,
  razorpay_order_id VARCHAR(128),
  razorpay_payment_id VARCHAR(128) UNIQUE,
  razorpay_signature VARCHAR(255),
  status VARCHAR(24) NOT NULL DEFAULT 'created'
    CHECK (status IN ('created', 'pending', 'authorized', 'captured', 'failed', 'cancelled', 'refunded')),
  method VARCHAR(64),
  amount NUMERIC(10,2) NOT NULL CHECK (amount >= 0),
  currency VARCHAR(8) NOT NULL DEFAULT 'INR',
  error_code VARCHAR(128),
  error_description TEXT,
  verified_via VARCHAR(32),
  gateway_payload JSONB,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (order_id, attempt_number)
);

CREATE INDEX IF NOT EXISTS idx_payment_attempts_order_id
  ON public.payment_attempts(order_id, attempt_number DESC);
CREATE INDEX IF NOT EXISTS idx_payment_attempts_user_id
  ON public.payment_attempts(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_attempts_rzp_order
  ON public.payment_attempts(razorpay_order_id);
CREATE INDEX IF NOT EXISTS idx_payment_attempts_status
  ON public.payment_attempts(status, updated_at DESC);

ALTER TABLE public.payment_attempts ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.razorpay_webhook_events (
  event_key VARCHAR(128) PRIMARY KEY,
  event_type VARCHAR(64) NOT NULL,
  razorpay_order_id VARCHAR(128),
  razorpay_payment_id VARCHAR(128),
  order_id VARCHAR(64),
  status VARCHAR(24) NOT NULL CHECK (status IN ('processed', 'ignored', 'failed')),
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rzp_webhook_payment_id
  ON public.razorpay_webhook_events(razorpay_payment_id);

ALTER TABLE public.razorpay_webhook_events ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.payment_support_requests (
  id VARCHAR(64) PRIMARY KEY,
  reference_code VARCHAR(64) NOT NULL UNIQUE,
  user_id VARCHAR(64) NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  order_id VARCHAR(64) NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  payment_attempt_id VARCHAR(64) REFERENCES public.payment_attempts(id) ON DELETE SET NULL,
  category VARCHAR(48) NOT NULL
    CHECK (category IN (
      'amount_deducted_not_confirmed',
      'payment_failed',
      'duplicate_payment',
      'receipt_missing',
      'refund_not_received',
      'other'
    )),
  description TEXT NOT NULL CHECK (char_length(btrim(description)) BETWEEN 10 AND 2000),
  transaction_ref VARCHAR(128),
  status VARCHAR(24) NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted', 'under_review', 'resolved', 'rejected')),
  admin_resolution_note TEXT,
  resolved_by VARCHAR(64) REFERENCES public.users(id) ON DELETE SET NULL,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_support_user
  ON public.payment_support_requests(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_support_status
  ON public.payment_support_requests(status, created_at DESC);

ALTER TABLE public.payment_support_requests ENABLE ROW LEVEL SECURITY;
