-- =============================================================================
-- YSM INFOTECH LMS — PRODUCTION POSTGRESQL RELATIONAL SCHEMA
-- Migration: 20261127000000_ysm_lms_production_schema.sql
-- Target: Supabase PostgreSQL (ACID Relational)
-- Description: Complete schema for Users, Live Training, Recorded E-Learning,
--              Independent Enrollments, Progress Tracking, Commerce, and RLS.
-- =============================================================================

-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- -----------------------------------------------------------------------------
-- 1. ENUMS & DOMAINS
-- -----------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE user_role AS ENUM ('student', 'instructor', 'admin');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE course_delivery_type AS ENUM ('LIVE_INSTRUCTOR_LED', 'RECORDED_SELF_PACED');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE course_status AS ENUM ('published', 'draft', 'archived');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE batch_status AS ENUM ('upcoming', 'ongoing', 'completed', 'cancelled');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE meeting_platform_type AS ENUM ('zoom', 'google_meet', 'microsoft_teams', 'custom');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE enrollment_status AS ENUM ('active', 'suspended', 'completed', 'expired');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE order_status AS ENUM ('pending', 'completed', 'failed', 'refunded');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE payment_status AS ENUM ('created', 'authorized', 'captured', 'failed', 'refunded');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE attendance_status AS ENUM ('present', 'absent', 'excused');
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- -----------------------------------------------------------------------------
-- 2. USERS & PROFILES
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(64) PRIMARY KEY,
  email VARCHAR(255) NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  name VARCHAR(255) NOT NULL,
  phone VARCHAR(32),
  role user_role NOT NULL DEFAULT 'student',
  avatar_url TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS student_profiles (
  id VARCHAR(64) PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  education_level VARCHAR(100),
  learning_goal TEXT,
  phone VARCHAR(32),
  city VARCHAR(100),
  country VARCHAR(100) DEFAULT 'India',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS instructor_profiles (
  id VARCHAR(64) PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  title VARCHAR(255) NOT NULL,
  bio TEXT,
  avatar_url TEXT,
  expertise TEXT[],
  years_experience INT DEFAULT 10,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 3. COURSE CATEGORIES & COURSES
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS course_categories (
  id VARCHAR(64) PRIMARY KEY,
  slug VARCHAR(128) NOT NULL UNIQUE,
  name VARCHAR(255) NOT NULL,
  description TEXT,
  icon_name VARCHAR(64),
  display_order INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS courses (
  id VARCHAR(64) PRIMARY KEY,
  slug VARCHAR(128) NOT NULL UNIQUE,
  title VARCHAR(255) NOT NULL,
  subtitle VARCHAR(500),
  description TEXT NOT NULL,
  overview_paragraphs TEXT[],
  category_id VARCHAR(64) NOT NULL REFERENCES course_categories(id) ON DELETE RESTRICT,
  category_slug VARCHAR(128) NOT NULL,
  category_name VARCHAR(255) NOT NULL,
  delivery_type course_delivery_type NOT NULL DEFAULT 'RECORDED_SELF_PACED',
  duration VARCHAR(64) NOT NULL,
  duration_value INT DEFAULT 8,
  duration_unit VARCHAR(32) DEFAULT 'Weeks',
  skill_level VARCHAR(64) NOT NULL DEFAULT 'Intermediate',
  training_mode VARCHAR(128) NOT NULL,
  price NUMERIC(10, 2) NOT NULL DEFAULT 9999.00 CHECK (price >= 0),
  regular_price NUMERIC(10, 2) NOT NULL DEFAULT 9999.00 CHECK (regular_price >= 0),
  discount_price NUMERIC(10, 2) NOT NULL DEFAULT 4999.00 CHECK (discount_price >= 0),
  selling_price NUMERIC(10, 2) NOT NULL DEFAULT 4999.00 CHECK (selling_price >= 0),
  discount_percentage INT DEFAULT 0 CHECK (discount_percentage BETWEEN 0 AND 100),
  discount_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  discount_starts_at TIMESTAMPTZ,
  discount_ends_at TIMESTAMPTZ,
  validity_type VARCHAR(32) NOT NULL DEFAULT 'lifetime',
  validity_duration INT DEFAULT 365,
  validity_duration_unit VARCHAR(32) DEFAULT 'Days',
  thumbnail_url TEXT NOT NULL,
  banner_url TEXT NOT NULL,
  promotional_video_url TEXT,
  promo_video_url TEXT,
  rating NUMERIC(3, 2) NOT NULL DEFAULT 5.0,
  reviews_count INT NOT NULL DEFAULT 0,
  students_count INT NOT NULL DEFAULT 0,
  is_published BOOLEAN NOT NULL DEFAULT FALSE,
  status course_status NOT NULL DEFAULT 'draft',
  is_featured BOOLEAN NOT NULL DEFAULT FALSE,
  instructor_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  instructor_name VARCHAR(255) NOT NULL,
  instructor_title VARCHAR(255),
  instructor_bio TEXT,
  instructor_avatar_url TEXT,
  instructor_ids VARCHAR(64)[],
  language VARCHAR(64) DEFAULT 'English',
  seo_title VARCHAR(255),
  seo_description TEXT,
  tags TEXT[],
  prerequisites TEXT[],
  learning_outcomes TEXT[],
  tools_covered TEXT[],
  feature_badges TEXT[],
  certificate_eligible BOOLEAN NOT NULL DEFAULT TRUE,
  display_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 4. CURRICULUM: SECTIONS & LESSONS (RECORDED & LIVE SYLLABUS)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS course_sections (
  id VARCHAR(64) PRIMARY KEY,
  course_id VARCHAR(64) NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  title VARCHAR(255) NOT NULL,
  display_order INT NOT NULL DEFAULT 0,
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS lessons (
  id VARCHAR(64) PRIMARY KEY,
  section_id VARCHAR(64) NOT NULL REFERENCES course_sections(id) ON DELETE CASCADE,
  course_id VARCHAR(64) NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  title VARCHAR(255) NOT NULL,
  description TEXT,
  video_provider VARCHAR(32) DEFAULT 'youtube',
  video_id VARCHAR(64),
  video_url TEXT,
  duration_seconds INT NOT NULL DEFAULT 900 CHECK (duration_seconds > 0),
  lesson_type VARCHAR(32) NOT NULL DEFAULT 'video',
  is_free_preview BOOLEAN NOT NULL DEFAULT FALSE,
  is_preview BOOLEAN NOT NULL DEFAULT FALSE,
  is_required BOOLEAN NOT NULL DEFAULT TRUE,
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  position INT NOT NULL DEFAULT 0,
  display_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 5. LIVE TRAINING: BATCHES, SESSIONS & ATTENDANCE
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS live_batches (
  id VARCHAR(64) PRIMARY KEY,
  course_id VARCHAR(64) NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  course_title VARCHAR(255),
  batch_code VARCHAR(64) NOT NULL UNIQUE,
  title VARCHAR(255) NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  schedule_description TEXT NOT NULL,
  time_zone VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata (IST)',
  meeting_platform meeting_platform_type NOT NULL DEFAULT 'google_meet',
  meeting_link TEXT, -- STRICTLY PROTECTED: only visible to assigned students/instructors
  meeting_id VARCHAR(128),
  meeting_passcode VARCHAR(128),
  instructor_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  instructor_name VARCHAR(255) NOT NULL,
  max_capacity INT NOT NULL DEFAULT 30 CHECK (max_capacity > 0),
  enrolled_count INT NOT NULL DEFAULT 0 CHECK (enrolled_count >= 0),
  status batch_status NOT NULL DEFAULT 'upcoming',
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS live_sessions (
  id VARCHAR(64) PRIMARY KEY,
  batch_id VARCHAR(64) NOT NULL REFERENCES live_batches(id) ON DELETE CASCADE,
  session_number INT NOT NULL DEFAULT 1,
  title VARCHAR(255) NOT NULL,
  session_date DATE NOT NULL,
  start_time VARCHAR(32) NOT NULL,
  end_time VARCHAR(32) NOT NULL,
  meeting_platform meeting_platform_type NOT NULL DEFAULT 'google_meet',
  meeting_link TEXT NOT NULL,
  meeting_id VARCHAR(128),
  meeting_passcode VARCHAR(128),
  status VARCHAR(32) NOT NULL DEFAULT 'scheduled', -- 'scheduled' | 'live' | 'completed' | 'cancelled'
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS batch_enrollments (
  id VARCHAR(64) PRIMARY KEY,
  batch_id VARCHAR(64) NOT NULL REFERENCES live_batches(id) ON DELETE CASCADE,
  student_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id VARCHAR(64) NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  enrolled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status VARCHAR(32) NOT NULL DEFAULT 'active',
  attendance_rate NUMERIC(5, 2) NOT NULL DEFAULT 100.00,
  UNIQUE(batch_id, student_id)
);

CREATE TABLE IF NOT EXISTS attendance_records (
  id VARCHAR(64) PRIMARY KEY,
  batch_id VARCHAR(64) NOT NULL REFERENCES live_batches(id) ON DELETE CASCADE,
  student_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_date DATE NOT NULL,
  session_topic VARCHAR(255) NOT NULL,
  status attendance_status NOT NULL DEFAULT 'present',
  marked_by_instructor_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(batch_id, student_id, session_date)
);

-- -----------------------------------------------------------------------------
-- 6. ENROLLMENTS & INDEPENDENT ENTITLEMENTS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS enrollments (
  id VARCHAR(64) PRIMARY KEY,
  student_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id VARCHAR(64) NOT NULL REFERENCES courses(id) ON DELETE RESTRICT,
  delivery_type course_delivery_type NOT NULL,
  batch_id VARCHAR(64) REFERENCES live_batches(id) ON DELETE SET NULL,
  source VARCHAR(32) NOT NULL DEFAULT 'purchase',
  status enrollment_status NOT NULL DEFAULT 'active',
  enrolled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ,
  completion_percentage INT NOT NULL DEFAULT 0 CHECK (completion_percentage BETWEEN 0 AND 100),
  last_accessed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(student_id, course_id)
);

-- -----------------------------------------------------------------------------
-- 7. PROGRESS TRACKING (RECORDED E-LEARNING)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS course_progress (
  id VARCHAR(64) PRIMARY KEY,
  enrollment_id VARCHAR(64) NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
  student_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id VARCHAR(64) NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  completed_lessons_count INT NOT NULL DEFAULT 0,
  total_lessons_count INT NOT NULL DEFAULT 0,
  progress_percentage INT NOT NULL DEFAULT 0 CHECK (progress_percentage BETWEEN 0 AND 100),
  last_lesson_id VARCHAR(64),
  is_completed BOOLEAN NOT NULL DEFAULT FALSE,
  completed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(student_id, course_id)
);

CREATE TABLE IF NOT EXISTS lesson_progress (
  id VARCHAR(64) PRIMARY KEY,
  enrollment_id VARCHAR(64) NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
  student_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id VARCHAR(64) NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  lesson_id VARCHAR(64) NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  is_completed BOOLEAN NOT NULL DEFAULT FALSE,
  video_progress_seconds NUMERIC(10, 2) NOT NULL DEFAULT 0.0 CHECK (video_progress_seconds >= 0),
  completed_at TIMESTAMPTZ,
  last_watched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(student_id, lesson_id)
);

-- -----------------------------------------------------------------------------
-- 8. COMMERCE & PAYMENTS (RAZORPAY)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS coupons (
  id VARCHAR(64) PRIMARY KEY,
  code VARCHAR(64) NOT NULL UNIQUE,
  discount_type VARCHAR(32) NOT NULL DEFAULT 'percentage',
  discount_value NUMERIC(10, 2) NOT NULL CHECK (discount_value > 0),
  max_discount_amount NUMERIC(10, 2),
  min_order_amount NUMERIC(10, 2) DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  expires_at TIMESTAMPTZ,
  usage_count INT NOT NULL DEFAULT 0,
  max_uses INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS orders (
  id VARCHAR(64) PRIMARY KEY,
  order_number VARCHAR(64) NOT NULL UNIQUE,
  user_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  course_id VARCHAR(64) NOT NULL REFERENCES courses(id) ON DELETE RESTRICT,
  course_title VARCHAR(255) NOT NULL,
  course_slug VARCHAR(128) NOT NULL,
  delivery_type course_delivery_type NOT NULL,
  base_price NUMERIC(10, 2) NOT NULL CHECK (base_price >= 0),
  discount_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.0 CHECK (discount_amount >= 0),
  coupon_code VARCHAR(64),
  total_amount NUMERIC(10, 2) NOT NULL CHECK (total_amount >= 0),
  currency VARCHAR(8) NOT NULL DEFAULT 'INR',
  status order_status NOT NULL DEFAULT 'pending',
  razorpay_order_id VARCHAR(128) UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payments (
  id VARCHAR(64) PRIMARY KEY,
  order_id VARCHAR(64) NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  razorpay_payment_id VARCHAR(128) NOT NULL UNIQUE,
  razorpay_order_id VARCHAR(128) NOT NULL,
  razorpay_signature TEXT NOT NULL,
  amount NUMERIC(10, 2) NOT NULL CHECK (amount >= 0),
  currency VARCHAR(8) NOT NULL DEFAULT 'INR',
  status payment_status NOT NULL DEFAULT 'captured',
  method VARCHAR(64),
  captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS refunds (
  id VARCHAR(64) PRIMARY KEY,
  order_id VARCHAR(64) NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  payment_id VARCHAR(64) NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
  amount NUMERIC(10, 2) NOT NULL CHECK (amount > 0),
  reason TEXT,
  processed_by_admin_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id VARCHAR(64) PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  action VARCHAR(64) NOT NULL,
  entity_type VARCHAR(64) NOT NULL,
  entity_id VARCHAR(64) NOT NULL,
  metadata JSONB,
  timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 9. PERFORMANCE INDEXES
-- -----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_courses_slug ON courses(slug);
CREATE INDEX IF NOT EXISTS idx_courses_category_id ON courses(category_id);
CREATE INDEX IF NOT EXISTS idx_courses_delivery_type ON courses(delivery_type);
CREATE INDEX IF NOT EXISTS idx_courses_instructor_id ON courses(instructor_id);
CREATE INDEX IF NOT EXISTS idx_courses_status ON courses(status);

CREATE INDEX IF NOT EXISTS idx_sections_course_id ON course_sections(course_id);
CREATE INDEX IF NOT EXISTS idx_sections_display_order ON course_sections(course_id, display_order);

CREATE INDEX IF NOT EXISTS idx_lessons_course_id ON lessons(course_id);
CREATE INDEX IF NOT EXISTS idx_lessons_section_id ON lessons(section_id);
CREATE INDEX IF NOT EXISTS idx_lessons_position ON lessons(section_id, position);

CREATE INDEX IF NOT EXISTS idx_live_batches_course_id ON live_batches(course_id);
CREATE INDEX IF NOT EXISTS idx_live_batches_instructor_id ON live_batches(instructor_id);
CREATE INDEX IF NOT EXISTS idx_live_batches_status ON live_batches(status);

CREATE INDEX IF NOT EXISTS idx_live_sessions_batch_id ON live_sessions(batch_id);
CREATE INDEX IF NOT EXISTS idx_live_sessions_date ON live_sessions(batch_id, session_date);

CREATE INDEX IF NOT EXISTS idx_enrollments_student_id ON enrollments(student_id);
CREATE INDEX IF NOT EXISTS idx_enrollments_course_id ON enrollments(course_id);
CREATE INDEX IF NOT EXISTS idx_enrollments_status ON enrollments(status);

CREATE INDEX IF NOT EXISTS idx_course_progress_lookup ON course_progress(student_id, course_id);
CREATE INDEX IF NOT EXISTS idx_lesson_progress_lookup ON lesson_progress(student_id, lesson_id);

CREATE INDEX IF NOT EXISTS idx_orders_user_id ON orders(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_payments_razorpay_order_id ON payments(razorpay_order_id);

-- -----------------------------------------------------------------------------
-- 10. ROW LEVEL SECURITY (RLS) POLICIES
-- -----------------------------------------------------------------------------
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE student_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE instructor_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE course_sections ENABLE ROW LEVEL SECURITY;
ALTER TABLE lessons ENABLE ROW LEVEL SECURITY;
ALTER TABLE live_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE live_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE batch_enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE course_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE lesson_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE coupons ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- Catalog is publicly readable for published courses
CREATE POLICY "Public courses are viewable by everyone" ON courses
  FOR SELECT USING (is_published = true AND status = 'published');

-- Students can read their own profiles and enrollments
CREATE POLICY "Users can read own record" ON users
  FOR SELECT USING (auth.uid()::text = id);

CREATE POLICY "Students can read own enrollments" ON enrollments
  FOR SELECT USING (auth.uid()::text = student_id);

CREATE POLICY "Students can read own lesson progress" ON lesson_progress
  FOR ALL USING (auth.uid()::text = student_id);

-- Meeting links are only viewable by authorized batch students
CREATE POLICY "Batch students can view assigned sessions" ON live_sessions
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM batch_enrollments be
      WHERE be.batch_id = live_sessions.batch_id
      AND be.student_id = auth.uid()::text
      AND be.status = 'active'
    )
  );

-- Admins and Service Role have full bypass
CREATE POLICY "Service role has full access" ON courses FOR ALL USING (auth.role() = 'service_role');
CREATE POLICY "Service role has full access on enrollments" ON enrollments FOR ALL USING (auth.role() = 'service_role');
CREATE POLICY "Service role has full access on orders" ON orders FOR ALL USING (auth.role() = 'service_role');
CREATE POLICY "Service role has full access on payments" ON payments FOR ALL USING (auth.role() = 'service_role');
