-- YSM Infotech LMS — Persistent Admin Lifecycle Notifications
-- Target Supabase Project: zktbvxkgupuqgunryvqg (DO NOT APPLY WITHOUT OWNER APPROVAL)

CREATE TABLE IF NOT EXISTS public.admin_notifications (
  id VARCHAR(64) PRIMARY KEY,
  dedupe_key VARCHAR(160) UNIQUE,
  event_type VARCHAR(48) NOT NULL CHECK (event_type IN (
    'NEW_REGISTRATION',
    'PAYMENT_FAILED',
    'PAYMENT_CAPTURED',
    'PAYMENT_VERIFICATION_PENDING',
    'PAYMENT_SUPPORT_REQUEST',
    'REFUND_COMPLETED'
  )),
  title VARCHAR(255) NOT NULL,
  message TEXT NOT NULL,
  student_id VARCHAR(64) REFERENCES public.users(id) ON DELETE CASCADE,
  order_id VARCHAR(64) REFERENCES public.orders(id) ON DELETE CASCADE,
  payment_attempt_id VARCHAR(64) REFERENCES public.payment_attempts(id) ON DELETE SET NULL,
  link_url VARCHAR(255),
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  read_at TIMESTAMPTZ,
  metadata JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_notifications_unread_created
  ON public.admin_notifications(is_read, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_notifications_event_type
  ON public.admin_notifications(event_type, created_at DESC);

ALTER TABLE public.admin_notifications ENABLE ROW LEVEL SECURITY;
