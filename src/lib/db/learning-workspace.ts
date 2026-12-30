import crypto from 'node:crypto';
import { getSessionSecret } from '@/lib/auth/session';
import { requirePool, withTransaction } from './postgres';
import {
  AllowedResourceExtension,
  LEARNING_RESOURCES_BUCKET,
} from '../storage/learning-constants';
import { deleteLearningResourceObject } from '../storage/learning-storage';

export interface LessonResourceRecord {
  id: string;
  lessonId: string;
  courseId: string;
  idempotencyKey?: string;
  title: string;
  description?: string;
  storageBucket: string;
  storagePath: string;
  originalFilename: string;
  mimeType: string;
  fileExtension: AllowedResourceExtension;
  fileSizeBytes: number;
  checksumSha256: string;
  uploadedBy?: string;
  displayOrder: number;
  isPublished: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface LessonNoteRecord {
  id: string;
  userId: string;
  courseId: string;
  lessonId: string;
  content: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface LessonNoteRevisionRecord {
  id: string;
  noteId: string;
  userId: string;
  content: string;
  version: number;
  createdAt: string;
}

export interface BookmarkedLessonRecord {
  bookmarkId: string;
  lessonId: string;
  courseId: string;
  courseTitle: string;
  courseSlug: string;
  sectionTitle: string;
  lessonTitle: string;
  durationSeconds: number;
  lessonType: string;
  createdAt: string;
}

function rowToResource(r: Record<string, unknown>): LessonResourceRecord {
  return {
    id: String(r.id),
    lessonId: String(r.lesson_id),
    courseId: String(r.course_id),
    idempotencyKey: r.idempotency_key ? String(r.idempotency_key) : undefined,
    title: String(r.title),
    description: r.description ? String(r.description) : undefined,
    storageBucket: String(r.storage_bucket),
    storagePath: String(r.storage_path),
    originalFilename: String(r.original_filename),
    mimeType: String(r.mime_type),
    fileExtension: String(r.file_extension) as AllowedResourceExtension,
    fileSizeBytes: Number(r.file_size_bytes),
    checksumSha256: String(r.checksum_sha256),
    uploadedBy: r.uploaded_by ? String(r.uploaded_by) : undefined,
    displayOrder: Number(r.display_order || 0),
    isPublished: Boolean(r.is_published),
    createdAt: new Date(String(r.created_at)).toISOString(),
    updatedAt: new Date(String(r.updated_at)).toISOString(),
  };
}

export async function listLessonResources(
  lessonId: string,
  includeUnpublished = false
): Promise<LessonResourceRecord[]> {
  const pool = requirePool();
  const res = await pool.query(
    `SELECT * FROM public.lesson_resources
     WHERE lesson_id = $1 ${includeUnpublished ? '' : 'AND is_published = TRUE'}
     ORDER BY display_order ASC, created_at ASC`,
    [lessonId]
  );
  return res.rows.map(rowToResource);
}

export async function listCourseResources(
  courseId: string,
  includeUnpublished = false
): Promise<LessonResourceRecord[]> {
  const pool = requirePool();
  const res = await pool.query(
    `SELECT * FROM public.lesson_resources
     WHERE course_id = $1 ${includeUnpublished ? '' : 'AND is_published = TRUE'}
     ORDER BY display_order ASC, created_at ASC`,
    [courseId]
  );
  return res.rows.map(rowToResource);
}

export async function getResourceWithPublicationContext(resourceId: string): Promise<{
  resource: LessonResourceRecord;
  lessonPublished: boolean;
  lessonFreePreview: boolean;
  coursePublished: boolean;
} | null> {
  const pool = requirePool();
  const res = await pool.query(
    `SELECT r.*,
            l.is_published AS lesson_published,
            (COALESCE(l.is_free_preview, FALSE) OR COALESCE(l.is_preview, FALSE)) AS lesson_free_preview,
            c.is_published AS course_published
     FROM public.lesson_resources r
     JOIN public.lessons l ON l.id = r.lesson_id AND l.course_id = r.course_id
     JOIN public.courses c ON c.id = r.course_id
     WHERE r.id = $1
     LIMIT 1`,
    [resourceId]
  );
  if (res.rows.length === 0) return null;
  const row = res.rows[0];
  return {
    resource: rowToResource(row),
    lessonPublished: Boolean(row.lesson_published),
    lessonFreePreview: Boolean(row.lesson_free_preview),
    coursePublished: Boolean(row.course_published),
  };
}

export async function findResourceByIdempotencyKey(
  idempotencyKey: string
): Promise<LessonResourceRecord | null> {
  const pool = requirePool();
  const res = await pool.query(
    `SELECT * FROM public.lesson_resources WHERE idempotency_key = $1 LIMIT 1`,
    [idempotencyKey]
  );
  return res.rows.length > 0 ? rowToResource(res.rows[0]) : null;
}

export async function createLessonResourceRecord(input: {
  lessonId: string;
  courseId: string;
  idempotencyKey?: string;
  title: string;
  description?: string;
  storagePath: string;
  originalFilename: string;
  mimeType: string;
  fileExtension: AllowedResourceExtension;
  fileSizeBytes: number;
  checksumSha256: string;
  uploadedBy: string;
  isPublished?: boolean;
}): Promise<{ resource: LessonResourceRecord; created: boolean }> {
  return withTransaction(async (client) => {
    if (input.idempotencyKey) {
      const existing = await client.query(
        `SELECT * FROM public.lesson_resources WHERE idempotency_key = $1 LIMIT 1`,
        [input.idempotencyKey]
      );
      if (existing.rows.length > 0) {
        return { resource: rowToResource(existing.rows[0]), created: false };
      }
    }

    const id = `res_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const inserted = await client.query(
      `INSERT INTO public.lesson_resources (
         id, lesson_id, course_id, idempotency_key, title, description,
         storage_bucket, storage_path, original_filename, mime_type,
         file_extension, file_size_bytes, checksum_sha256, uploaded_by, is_published
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
       RETURNING *`,
      [
        id,
        input.lessonId,
        input.courseId,
        input.idempotencyKey || null,
        input.title.trim(),
        input.description?.trim() || null,
        LEARNING_RESOURCES_BUCKET,
        input.storagePath,
        input.originalFilename,
        input.mimeType,
        input.fileExtension,
        input.fileSizeBytes,
        input.checksumSha256,
        input.uploadedBy,
        input.isPublished ?? true,
      ]
    );
    return { resource: rowToResource(inserted.rows[0]), created: true };
  });
}

export async function replaceLessonResourceRecord(input: {
  resourceId: string;
  lessonId: string;
  courseId: string;
  operationId: string;
  title?: string;
  storagePath: string;
  originalFilename: string;
  mimeType: string;
  fileExtension: AllowedResourceExtension;
  fileSizeBytes: number;
  checksumSha256: string;
  uploadedBy: string;
}): Promise<{ resource: LessonResourceRecord; oldStoragePath: string }> {
  return withTransaction(async (client) => {
    const existingRes = await client.query(
      `SELECT * FROM public.lesson_resources
       WHERE id = $1 AND lesson_id = $2 AND course_id = $3
       FOR UPDATE`,
      [input.resourceId, input.lessonId, input.courseId]
    );
    if (existingRes.rows.length === 0) {
      throw new Error('NOT_FOUND: Resource not found for this lesson and course.');
    }
    const prev = existingRes.rows[0];
    const oldStoragePath = String(prev.storage_path);

    const updated = await client.query(
      `UPDATE public.lesson_resources
       SET title = COALESCE($1, title),
           storage_path = $2,
           original_filename = $3,
           mime_type = $4,
           file_extension = $5,
           file_size_bytes = $6,
           checksum_sha256 = $7,
           uploaded_by = $8,
           updated_at = NOW()
       WHERE id = $9
       RETURNING *`,
      [
        input.title?.trim() || null,
        input.storagePath,
        input.originalFilename,
        input.mimeType,
        input.fileExtension,
        input.fileSizeBytes,
        input.checksumSha256,
        input.uploadedBy,
        input.resourceId,
      ]
    );

    if (oldStoragePath !== input.storagePath) {
      await client.query(
        `INSERT INTO public.storage_cleanup_queue (
           id, operation_id, storage_bucket, storage_path, reason
         ) VALUES ($1, $2, $3, $4, 'replaced')
         ON CONFLICT (storage_bucket, storage_path) DO NOTHING`,
        [`scq_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`, input.operationId, LEARNING_RESOURCES_BUCKET, oldStoragePath]
      );
    }

    return { resource: rowToResource(updated.rows[0]), oldStoragePath };
  });
}

export async function deleteLessonResourceRecord(input: {
  resourceId: string;
  lessonId: string;
  courseId: string;
  operationId: string;
}): Promise<{ deleted: boolean; storagePath?: string }> {
  return withTransaction(async (client) => {
    const del = await client.query(
      `DELETE FROM public.lesson_resources
       WHERE id = $1 AND lesson_id = $2 AND course_id = $3
       RETURNING storage_bucket, storage_path`,
      [input.resourceId, input.lessonId, input.courseId]
    );
    if (del.rows.length === 0) {
      return { deleted: false };
    }
    const { storage_bucket, storage_path } = del.rows[0];
    await client.query(
      `INSERT INTO public.storage_cleanup_queue (
         id, operation_id, storage_bucket, storage_path, reason
       ) VALUES ($1, $2, $3, $4, 'deleted')
       ON CONFLICT (storage_bucket, storage_path) DO NOTHING`,
      [`scq_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`, input.operationId, String(storage_bucket), String(storage_path)]
    );
    return { deleted: true, storagePath: String(storage_path) };
  });
}

export async function enqueueFailedUploadCleanup(
  operationId: string,
  storagePath: string
): Promise<void> {
  const pool = requirePool();
  await pool.query(
    `INSERT INTO public.storage_cleanup_queue (
       id, operation_id, storage_bucket, storage_path, reason
     ) VALUES ($1, $2, $3, $4, 'failed_insert')
     ON CONFLICT (storage_bucket, storage_path) DO NOTHING`,
    [`scq_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`, operationId, LEARNING_RESOURCES_BUCKET, storagePath]
  );
}

/**
 * Concurrency-safe storage cleanup worker:
 * - Claims due rows with locked_until / locked_by.
 * - Verifies object is NOT still referenced by lesson_resources before deleting.
 * - Moves rows to dead_letter after 10 failed attempts.
 */
export async function processStorageCleanupQueue(
  workerId: string,
  limit = 25
): Promise<{ processed: number; deleted: number; deadLettered: number; skippedReferenced: number }> {
  const pool = requirePool();
  const claimed = await withTransaction(async (client) => {
    const res = await client.query(
      `UPDATE public.storage_cleanup_queue q
       SET status = 'processing',
           locked_by = $1,
           locked_until = NOW() + interval '2 minutes'
       WHERE q.id IN (
         SELECT id FROM public.storage_cleanup_queue
         WHERE (status = 'pending' OR (status = 'processing' AND (locked_until IS NULL OR locked_until < NOW())))
           AND next_attempt_at <= NOW()
           AND attempts < 10
         ORDER BY next_attempt_at ASC
         LIMIT $2
         FOR UPDATE SKIP LOCKED
       )
       RETURNING *`,
      [workerId, limit]
    );
    return res.rows;
  });

  let deleted = 0;
  let deadLettered = 0;
  let skippedReferenced = 0;

  for (const job of claimed) {
    const stillReferenced = await pool.query(
      `SELECT 1 FROM public.lesson_resources WHERE storage_bucket = $1 AND storage_path = $2 LIMIT 1`,
      [job.storage_bucket, job.storage_path]
    );
    if (stillReferenced.rows.length > 0) {
      await pool.query(`DELETE FROM public.storage_cleanup_queue WHERE id = $1`, [job.id]);
      skippedReferenced++;
      continue;
    }

    try {
      await deleteLearningResourceObject(String(job.storage_path));
      await pool.query(`DELETE FROM public.storage_cleanup_queue WHERE id = $1`, [job.id]);
      deleted++;
    } catch (err) {
      const nextAttempts = Number(job.attempts || 0) + 1;
      const isDead = nextAttempts >= 10;
      const msg = err instanceof Error ? err.message.slice(0, 500) : 'Storage cleanup error';
      await pool.query(
        `UPDATE public.storage_cleanup_queue
         SET attempts = $1,
             last_error = $2,
             locked_by = NULL,
             locked_until = NULL,
             status = $3,
             dead_lettered_at = CASE WHEN $3 = 'dead_letter' THEN NOW() ELSE NULL END,
             next_attempt_at = NOW() + (interval '5 minutes' * POWER(2, LEAST($1, 6)))
         WHERE id = $4`,
        [nextAttempts, msg, isDead ? 'dead_letter' : 'pending', job.id]
      );
      if (isDead) deadLettered++;
    }
  }

  return { processed: claimed.length, deleted, deadLettered, skippedReferenced };
}

export async function recordResourceDownloadAudit(input: {
  resourceId: string;
  lessonId: string;
  courseId: string;
  userId: string;
  ipAddress?: string;
}): Promise<void> {
  const pool = requirePool();
  const salt = getSessionSecret();
  const ipHash = input.ipAddress
    ? crypto.createHmac('sha256', salt).update(input.ipAddress).digest('hex')
    : null;

  await pool.query(
    `INSERT INTO public.lesson_resource_downloads (id, resource_id, lesson_id, course_id, user_id, ip_hash)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [`dl_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`, input.resourceId, input.lessonId, input.courseId, input.userId, ipHash]
  );
}

export async function getLessonNoteWithRevisions(
  userId: string,
  lessonId: string
): Promise<{ note: LessonNoteRecord | null; revisions: LessonNoteRevisionRecord[] }> {
  const pool = requirePool();
  const noteRes = await pool.query(
    `SELECT * FROM public.lesson_notes WHERE user_id = $1 AND lesson_id = $2 LIMIT 1`,
    [userId, lessonId]
  );
  if (noteRes.rows.length === 0) {
    return { note: null, revisions: [] };
  }
  const n = noteRes.rows[0];
  const revRes = await pool.query(
    `SELECT * FROM public.lesson_note_revisions WHERE note_id = $1 AND user_id = $2 ORDER BY version DESC LIMIT 20`,
    [n.id, userId]
  );
  return {
    note: {
      id: String(n.id),
      userId: String(n.user_id),
      courseId: String(n.course_id),
      lessonId: String(n.lesson_id),
      content: String(n.content),
      version: Number(n.version),
      createdAt: new Date(String(n.created_at)).toISOString(),
      updatedAt: new Date(String(n.updated_at)).toISOString(),
    },
    revisions: revRes.rows.map((r: Record<string, unknown>) => ({
      id: String(r.id),
      noteId: String(r.note_id),
      userId: String(r.user_id),
      content: String(r.content),
      version: Number(r.version),
      createdAt: new Date(String(r.created_at)).toISOString(),
    })),
  };
}

export async function saveLessonNoteOptimistic(input: {
  userId: string;
  courseId: string;
  lessonId: string;
  content: string;
  expectedVersion: number;
}): Promise<{ conflict: boolean; note: LessonNoteRecord }> {
  return withTransaction(async (client) => {
    const existingRes = await client.query(
      `SELECT * FROM public.lesson_notes WHERE user_id = $1 AND lesson_id = $2 FOR UPDATE`,
      [input.userId, input.lessonId]
    );

    let savedRow;
    if (existingRes.rows.length === 0) {
      if (input.expectedVersion !== 0 && input.expectedVersion !== 1) {
        throw new Error('Invalid initial note version.');
      }
      const id = `note_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
      const ins = await client.query(
        `INSERT INTO public.lesson_notes (id, user_id, course_id, lesson_id, content, version)
         VALUES ($1, $2, $3, $4, $5, 1)
         RETURNING *`,
        [id, input.userId, input.courseId, input.lessonId, input.content]
      );
      savedRow = ins.rows[0];
    } else {
      const current = existingRes.rows[0];
      if (Number(current.version) !== input.expectedVersion) {
        return {
          conflict: true,
          note: {
            id: String(current.id),
            userId: String(current.user_id),
            courseId: String(current.course_id),
            lessonId: String(current.lesson_id),
            content: String(current.content),
            version: Number(current.version),
            createdAt: new Date(String(current.created_at)).toISOString(),
            updatedAt: new Date(String(current.updated_at)).toISOString(),
          },
        };
      }

      const upd = await client.query(
        `UPDATE public.lesson_notes
         SET content = $1, version = version + 1, updated_at = NOW()
         WHERE id = $2 AND user_id = $3
         RETURNING *`,
        [input.content, current.id, input.userId]
      );
      savedRow = upd.rows[0];
    }

    // Record revision and prune beyond latest 20
    await client.query(
      `INSERT INTO public.lesson_note_revisions (id, note_id, user_id, content, version)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        `nrev_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
        savedRow.id,
        input.userId,
        input.content,
        Number(savedRow.version),
      ]
    );
    await client.query(
      `DELETE FROM public.lesson_note_revisions
       WHERE note_id = $1 AND id NOT IN (
         SELECT id FROM public.lesson_note_revisions
         WHERE note_id = $1
         ORDER BY version DESC
         LIMIT 20
       )`,
      [savedRow.id]
    );

    return {
      conflict: false,
      note: {
        id: String(savedRow.id),
        userId: String(savedRow.user_id),
        courseId: String(savedRow.course_id),
        lessonId: String(savedRow.lesson_id),
        content: String(savedRow.content),
        version: Number(savedRow.version),
        createdAt: new Date(String(savedRow.created_at)).toISOString(),
        updatedAt: new Date(String(savedRow.updated_at)).toISOString(),
      },
    };
  });
}

export async function getCourseBookmarks(userId: string, courseId: string): Promise<string[]> {
  const pool = requirePool();
  const res = await pool.query(
    `SELECT lesson_id FROM public.lesson_bookmarks WHERE user_id = $1 AND course_id = $2`,
    [userId, courseId]
  );
  return res.rows.map((r: Record<string, unknown>) => String(r.lesson_id));
}

export async function toggleLessonBookmark(
  userId: string,
  courseId: string,
  lessonId: string
): Promise<boolean> {
  return withTransaction(async (client) => {
    const del = await client.query(
      `DELETE FROM public.lesson_bookmarks WHERE user_id = $1 AND lesson_id = $2 RETURNING id`,
      [userId, lessonId]
    );
    if (del.rows.length > 0) {
      return false;
    }
    await client.query(
      `INSERT INTO public.lesson_bookmarks (id, user_id, course_id, lesson_id)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, lesson_id) DO NOTHING`,
      [`bmk_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`, userId, courseId, lessonId]
    );
    return true;
  });
}

export async function listUserBookmarkedLessons(userId: string): Promise<BookmarkedLessonRecord[]> {
  const pool = requirePool();
  const res = await pool.query(
    `SELECT b.id AS bookmark_id, b.lesson_id, b.course_id, b.created_at,
            c.title AS course_title, c.slug AS course_slug,
            s.title AS section_title,
            l.title AS lesson_title, l.duration_seconds, l.lesson_type
     FROM public.lesson_bookmarks b
     JOIN public.lessons l ON l.id = b.lesson_id AND l.course_id = b.course_id
     JOIN public.course_sections s ON s.id = l.section_id
     JOIN public.courses c ON c.id = b.course_id
     WHERE b.user_id = $1
       AND l.is_published = TRUE
       AND c.is_published = TRUE
     ORDER BY b.created_at DESC`,
    [userId]
  );
  return res.rows.map((r: Record<string, unknown>) => ({
    bookmarkId: String(r.bookmark_id),
    lessonId: String(r.lesson_id),
    courseId: String(r.course_id),
    courseTitle: String(r.course_title),
    courseSlug: String(r.course_slug),
    sectionTitle: String(r.section_title),
    lessonTitle: String(r.lesson_title),
    durationSeconds: Number(r.duration_seconds || 0),
    lessonType: String(r.lesson_type || 'video'),
    createdAt: new Date(String(r.created_at)).toISOString(),
  }));
}
