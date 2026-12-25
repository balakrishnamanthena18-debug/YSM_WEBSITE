-- Phase 2A (Hardened): Lesson Resources, Download Audit, Storage Cleanup Queue,
-- Personal Notes (with Owner-Bound Revisions) & Bookmarks
-- Target: YSM Infotech LMS (PostgreSQL / Supabase)

BEGIN;

-- 1. Dedicated composite unique constraint on public.lessons created solely by this migration
--    so rollback can drop it cleanly without affecting pre-existing constraints.
ALTER TABLE public.lessons
  ADD CONSTRAINT uq_lessons_id_course_id_p2a UNIQUE (id, course_id);

-- 2. Lesson Resources (idempotency_key + opaque storage_path + configurable app size cap)
CREATE TABLE IF NOT EXISTS public.lesson_resources (
  id                VARCHAR PRIMARY KEY,
  lesson_id         VARCHAR NOT NULL,
  course_id         VARCHAR NOT NULL,
  idempotency_key   VARCHAR(128) UNIQUE,
  title             VARCHAR(200) NOT NULL CHECK (char_length(trim(title)) BETWEEN 2 AND 200),
  description       TEXT,
  storage_bucket    VARCHAR(64) NOT NULL DEFAULT 'learning-resources',
  storage_path      VARCHAR(512) NOT NULL UNIQUE,
  original_filename VARCHAR(255) NOT NULL,
  mime_type         VARCHAR(128) NOT NULL,
  file_extension    VARCHAR(16) NOT NULL CHECK (file_extension IN ('pdf', 'docx', 'xlsx', 'csv', 'zip')),
  file_size_bytes   BIGINT NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 52428800),
  checksum_sha256   VARCHAR(64) NOT NULL CHECK (checksum_sha256 ~ '^[a-f0-9]{64}$'),
  uploaded_by       VARCHAR REFERENCES public.users(id) ON DELETE SET NULL,
  display_order     INT NOT NULL DEFAULT 0,
  is_published      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_lesson_resources_id_lesson_course UNIQUE (id, lesson_id, course_id),
  CONSTRAINT fk_lesson_resources_lesson_course
    FOREIGN KEY (lesson_id, course_id)
    REFERENCES public.lessons(id, course_id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_lesson_resources_lesson_order
  ON public.lesson_resources (lesson_id, display_order, created_at);
CREATE INDEX IF NOT EXISTS idx_lesson_resources_course
  ON public.lesson_resources (course_id);

-- 3. Resource Download Audit History (composite FK binds exact resource + lesson + course)
CREATE TABLE IF NOT EXISTS public.lesson_resource_downloads (
  id             VARCHAR PRIMARY KEY,
  resource_id    VARCHAR NOT NULL,
  lesson_id      VARCHAR NOT NULL,
  course_id      VARCHAR NOT NULL,
  user_id        VARCHAR NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  ip_hash        VARCHAR(64),
  downloaded_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_resource_downloads_resource_lesson_course
    FOREIGN KEY (resource_id, lesson_id, course_id)
    REFERENCES public.lesson_resources(id, lesson_id, course_id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_resource_downloads_resource_time
  ON public.lesson_resource_downloads (resource_id, downloaded_at DESC);
CREATE INDEX IF NOT EXISTS idx_resource_downloads_user_time
  ON public.lesson_resource_downloads (user_id, downloaded_at DESC);

-- 4. Hardened Retryable Storage Cleanup Queue (operation correlation, worker locks, dead-letter)
CREATE TABLE IF NOT EXISTS public.storage_cleanup_queue (
  id               VARCHAR PRIMARY KEY,
  operation_id     VARCHAR(128) NOT NULL,
  storage_bucket   VARCHAR(64) NOT NULL,
  storage_path     VARCHAR(512) NOT NULL,
  reason           VARCHAR(64) NOT NULL CHECK (reason IN ('replaced', 'deleted', 'failed_insert')),
  status           VARCHAR(24) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'dead_letter')),
  attempts         INT NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error       TEXT,
  locked_until     TIMESTAMPTZ,
  locked_by        VARCHAR(128),
  next_attempt_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  dead_lettered_at TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_storage_cleanup_bucket_path UNIQUE (storage_bucket, storage_path)
);

CREATE INDEX IF NOT EXISTS idx_storage_cleanup_due
  ON public.storage_cleanup_queue (status, next_attempt_at ASC)
  WHERE status IN ('pending', 'processing');

CREATE INDEX IF NOT EXISTS idx_storage_cleanup_operation
  ON public.storage_cleanup_queue (operation_id);

-- 5. Persistent Personal Lesson Notes (Optimistic Concurrency + Owner-Bound Unique Key)
CREATE TABLE IF NOT EXISTS public.lesson_notes (
  id          VARCHAR PRIMARY KEY,
  user_id     VARCHAR NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  course_id   VARCHAR NOT NULL,
  lesson_id   VARCHAR NOT NULL,
  content     TEXT NOT NULL DEFAULT '' CHECK (char_length(content) <= 20000),
  version     INT NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_lesson_notes_user_lesson UNIQUE (user_id, lesson_id),
  CONSTRAINT uq_lesson_notes_id_user UNIQUE (id, user_id),
  CONSTRAINT fk_lesson_notes_lesson_course
    FOREIGN KEY (lesson_id, course_id)
    REFERENCES public.lessons(id, course_id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_lesson_notes_user_course
  ON public.lesson_notes (user_id, course_id, updated_at DESC);

-- 6. Lesson Note Revisions (composite FK guarantees revision user_id === note owner)
CREATE TABLE IF NOT EXISTS public.lesson_note_revisions (
  id          VARCHAR PRIMARY KEY,
  note_id     VARCHAR NOT NULL,
  user_id     VARCHAR NOT NULL,
  content     TEXT NOT NULL,
  version     INT NOT NULL CHECK (version >= 1),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_note_revisions_note_owner
    FOREIGN KEY (note_id, user_id)
    REFERENCES public.lesson_notes(id, user_id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_lesson_note_revisions_note_ver
  ON public.lesson_note_revisions (note_id, version DESC);

-- 7. Persistent Student Bookmarks
CREATE TABLE IF NOT EXISTS public.lesson_bookmarks (
  id          VARCHAR PRIMARY KEY,
  user_id     VARCHAR NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  course_id   VARCHAR NOT NULL,
  lesson_id   VARCHAR NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_lesson_bookmarks_user_lesson UNIQUE (user_id, lesson_id),
  CONSTRAINT fk_lesson_bookmarks_lesson_course
    FOREIGN KEY (lesson_id, course_id)
    REFERENCES public.lessons(id, course_id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_lesson_bookmarks_user_created
  ON public.lesson_bookmarks (user_id, created_at DESC);

-- 8. Row-Level Security (Default-Deny for PostgREST anon/authenticated; server pg pool enforces RBAC)
ALTER TABLE public.lesson_resources          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lesson_resource_downloads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.storage_cleanup_queue     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lesson_notes              ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lesson_note_revisions     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lesson_bookmarks          ENABLE ROW LEVEL SECURITY;

COMMIT;
