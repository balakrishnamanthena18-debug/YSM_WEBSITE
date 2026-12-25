-- YSM Infotech LMS — Additive Migration for Admin Certificates & Announcements
-- Target: zktbvxkgupuqgunryvqg (DO NOT APPLY WITHOUT OWNER APPROVAL)

CREATE TABLE IF NOT EXISTS public.certificates (
  id VARCHAR(64) PRIMARY KEY,
  student_id VARCHAR(64) NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  course_id VARCHAR(64) NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  certificate_number VARCHAR(64) NOT NULL UNIQUE,
  verification_code VARCHAR(64) NOT NULL UNIQUE,
  student_name VARCHAR(255) NOT NULL,
  course_title VARCHAR(255) NOT NULL,
  accreditation_badge VARCHAR(128) NOT NULL DEFAULT 'ISO 9001:2015 Certified',
  status VARCHAR(24) NOT NULL DEFAULT 'issued' CHECK (status IN ('issued', 'revoked')),
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  issued_by VARCHAR(64) REFERENCES public.users(id) ON DELETE SET NULL,
  revoked_at TIMESTAMPTZ,
  revocation_reason TEXT,
  revoked_by VARCHAR(64) REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (student_id, course_id)
);

CREATE INDEX IF NOT EXISTS idx_certificates_student_id ON public.certificates(student_id);
CREATE INDEX IF NOT EXISTS idx_certificates_course_id ON public.certificates(course_id);
CREATE INDEX IF NOT EXISTS idx_certificates_number ON public.certificates(certificate_number);

ALTER TABLE public.certificates ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.announcements (
  id VARCHAR(64) PRIMARY KEY,
  title VARCHAR(255) NOT NULL,
  message TEXT NOT NULL,
  target_audience VARCHAR(32) NOT NULL DEFAULT 'all_students'
    CHECK (target_audience IN ('all_students', 'specific_course', 'instructors', 'administrators')),
  course_id VARCHAR(64) REFERENCES public.courses(id) ON DELETE SET NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'scheduled', 'published', 'archived')),
  scheduled_for TIMESTAMPTZ,
  published_at TIMESTAMPTZ,
  email_sent_at TIMESTAMPTZ,
  created_by VARCHAR(64) REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_announcements_status ON public.announcements(status);
CREATE INDEX IF NOT EXISTS idx_announcements_created_at ON public.announcements(created_at DESC);

ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
