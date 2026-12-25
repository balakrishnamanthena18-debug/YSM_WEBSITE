-- YSM Infotech LMS — Additive Migration for Internal Admin Student Notes
-- Target: zktbvxkgupuqgunryvqg (DO NOT APPLY WITHOUT OWNER APPROVAL)

CREATE TABLE IF NOT EXISTS public.student_notes (
  id VARCHAR(64) PRIMARY KEY,
  student_id VARCHAR(64) NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  note_content TEXT NOT NULL,
  created_by VARCHAR(64) REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_student_notes_content_length
    CHECK (char_length(btrim(note_content)) BETWEEN 2 AND 5000)
);

CREATE INDEX IF NOT EXISTS idx_student_notes_student_created_at
  ON public.student_notes(student_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_student_notes_created_at
  ON public.student_notes(created_at DESC);

ALTER TABLE public.student_notes ENABLE ROW LEVEL SECURITY;
