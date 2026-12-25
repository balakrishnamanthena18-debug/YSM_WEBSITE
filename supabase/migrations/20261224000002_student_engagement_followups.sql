-- YSM Infotech LMS — Additive Migration for Student Engagement Follow-ups & Notification Logs
-- Target: zktbvxkgupuqgunryvqg (DO NOT APPLY WITHOUT OWNER APPROVAL)

CREATE TABLE IF NOT EXISTS public.student_followups (
  id VARCHAR(64) PRIMARY KEY,
  student_id VARCHAR(64) NOT NULL UNIQUE REFERENCES public.users(id) ON DELETE CASCADE,
  status VARCHAR(24) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'contacted', 'resolved')),
  risk_reasons JSONB NOT NULL DEFAULT '[]'::jsonb,
  follow_up_date TIMESTAMPTZ,
  assigned_admin_id VARCHAR(64) REFERENCES public.users(id) ON DELETE SET NULL,
  note TEXT CHECK (note IS NULL OR char_length(btrim(note)) <= 2000),
  updated_by VARCHAR(64) REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_student_followups_status
  ON public.student_followups(status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_student_followups_admin
  ON public.student_followups(assigned_admin_id);

ALTER TABLE public.student_followups ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.engagement_notification_logs (
  id VARCHAR(64) PRIMARY KEY,
  student_id VARCHAR(64) NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  campaign_key VARCHAR(64) NOT NULL
    CHECK (campaign_key IN (
      'welcome_start',
      'inactivity_7d',
      'inactivity_14d',
      'completion_encouragement',
      'expiry_reminder'
    )),
  recipient_email VARCHAR(255) NOT NULL,
  subject VARCHAR(255) NOT NULL,
  status VARCHAR(24) NOT NULL CHECK (status IN ('accepted', 'failed')),
  smtp_message_id VARCHAR(255),
  error_code VARCHAR(128),
  sent_by VARCHAR(64) REFERENCES public.users(id) ON DELETE SET NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_engagement_notif_student_campaign
  ON public.engagement_notification_logs(student_id, campaign_key, sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_engagement_notif_sent_at
  ON public.engagement_notification_logs(sent_at DESC);

ALTER TABLE public.engagement_notification_logs ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.engagement_campaign_claims (
  student_id VARCHAR(64) NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  campaign_key VARCHAR(64) NOT NULL
    CHECK (campaign_key IN (
      'welcome_start',
      'inactivity_7d',
      'inactivity_14d',
      'completion_encouragement',
      'expiry_reminder'
    )),
  claim_token VARCHAR(64) NOT NULL,
  status VARCHAR(24) NOT NULL CHECK (status IN ('claiming', 'accepted', 'failed')),
  claimed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_accepted_at TIMESTAMPTZ,
  PRIMARY KEY (student_id, campaign_key)
);

CREATE INDEX IF NOT EXISTS idx_engagement_claims_status_claimed_at
  ON public.engagement_campaign_claims(status, claimed_at);

ALTER TABLE public.engagement_campaign_claims ENABLE ROW LEVEL SECURITY;
