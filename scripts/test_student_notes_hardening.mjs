import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const migrationSql = fs.readFileSync(
  path.join(root, 'supabase/migrations/20261224000001_student_notes.sql'),
  'utf8'
);
const actionsTs = fs.readFileSync(
  path.join(root, 'src/app/actions/admin-students.ts'),
  'utf8'
);
const clientTsx = fs.readFileSync(
  path.join(root, 'src/components/admin/Student360Client.tsx'),
  'utf8'
);

// 1. Migration idempotency, composite index, CHECK constraint, and RLS
assert.match(migrationSql, /CREATE TABLE IF NOT EXISTS public\.student_notes/i);
assert.match(
  migrationSql,
  /CONSTRAINT chk_student_notes_content_length\s+CHECK\s*\(\s*char_length\(btrim\(note_content\)\)\s+BETWEEN\s+2\s+AND\s+5000\s*\)/i
);
assert.match(
  migrationSql,
  /CREATE INDEX IF NOT EXISTS idx_student_notes_student_created_at\s+ON public\.student_notes\(student_id,\s*created_at DESC\)/i
);
assert.match(migrationSql, /ALTER TABLE public\.student_notes ENABLE ROW LEVEL SECURITY;/i);
assert.doesNotMatch(migrationSql, /\b(DROP|TRUNCATE)\b/i);

// 2. Server actions validation, RBAC, and zero-row delete guard
assert.match(actionsTs, /const MIN_STUDENT_NOTE_LENGTH = 2;/);
assert.match(actionsTs, /const MAX_STUDENT_NOTE_LENGTH = 5000;/);
assert.match(actionsTs, /addStudentNoteAction[\s\S]*?await requireAdmin\(\)/);
assert.match(actionsTs, /addStudentNoteAction[\s\S]*?content\.length > MAX_STUDENT_NOTE_LENGTH/);
assert.match(actionsTs, /deleteStudentNoteAction[\s\S]*?await requireAdmin\(\)/);
assert.match(
  actionsTs,
  /deleteStudentNoteAction[\s\S]*?deletedCount = res\.rowCount \?\? 0;[\s\S]*?if \(deletedCount === 0\)[\s\S]*?return \{ success: false/
);

const deleteFnBody = actionsTs.slice(actionsTs.indexOf('export async function deleteStudentNoteAction'));
assert.ok(
  deleteFnBody.indexOf('if (deletedCount === 0)') < deleteFnBody.indexOf("logAuditAction(admin.id, 'STUDENT_NOTE_DELETED'"),
  'STUDENT_NOTE_DELETED audit log must only execute after deletedCount > 0 check'
);

// 3. UI alignment
assert.match(clientTsx, /minLength=\{2\}/);
assert.match(clientTsx, /maxLength=\{5000\}/);
assert.match(clientTsx, /handleDeleteNote[\s\S]*?setFeedback\(\{ type: 'err'/);

console.log('PASS: Student Notes migration & hardening verification (all assertions passed).');
