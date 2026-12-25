-- YSM Infotech LMS — Student Placement & Alumni Success Profiles
-- Target Supabase Project: zktbvxkgupuqgunryvqg (DO NOT APPLY WITHOUT OWNER APPROVAL)

CREATE TABLE IF NOT EXISTS public.placement_profiles (
  id VARCHAR(64) PRIMARY KEY,
  candidate_name VARCHAR(255) NOT NULL CHECK (char_length(btrim(candidate_name)) >= 2),
  candidate_image_url TEXT NOT NULL CHECK (char_length(btrim(candidate_image_url)) >= 1),
  candidate_location VARCHAR(128),
  company_name VARCHAR(255) NOT NULL CHECK (char_length(btrim(company_name)) >= 2),
  company_logo_url TEXT,
  job_title VARCHAR(255) NOT NULL CHECK (char_length(btrim(job_title)) >= 2),
  employment_type VARCHAR(64),
  course_id VARCHAR(64) NOT NULL REFERENCES public.courses(id) ON DELETE RESTRICT,
  placement_date DATE NOT NULL,
  placement_year INTEGER GENERATED ALWAYS AS (EXTRACT(YEAR FROM placement_date)::INTEGER) STORED,
  course_completion_date DATE,
  testimonial TEXT CHECK (testimonial IS NULL OR char_length(btrim(testimonial)) <= 600),
  linkedin_url TEXT,
  is_featured BOOLEAN NOT NULL DEFAULT false,
  display_order INTEGER NOT NULL DEFAULT 0,
  consent_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  consent_recorded_at TIMESTAMPTZ,
  status VARCHAR(24) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by VARCHAR(64) REFERENCES public.users(id) ON DELETE SET NULL,
  CONSTRAINT placement_profiles_publish_requires_consent
    CHECK (status <> 'published' OR (consent_confirmed = TRUE AND consent_recorded_at IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS idx_placement_profiles_public_sort
  ON public.placement_profiles(status, placement_date DESC, display_order ASC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_placement_profiles_course_id
  ON public.placement_profiles(course_id);

CREATE INDEX IF NOT EXISTS idx_placement_profiles_year
  ON public.placement_profiles(placement_year DESC);

ALTER TABLE public.placement_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS placement_profiles_public_read ON public.placement_profiles;
CREATE POLICY placement_profiles_public_read
  ON public.placement_profiles
  FOR SELECT
  TO anon, authenticated
  USING (status = 'published');
