'use server';

import { revalidatePath } from 'next/cache';
import { requireAuth } from '@/lib/auth/session';
import { requireAdmin } from '@/lib/auth/authorization';
import { getLessonById, hasCourseAccess } from '@/lib/db';
import {
  getCourseBookmarks,
  getLessonNoteWithRevisions,
  listLessonResources,
  processStorageCleanupQueue,
  saveLessonNoteOptimistic,
  toggleLessonBookmark,
} from '@/lib/db/learning-workspace';

async function assertLessonReadAccess(userId: string, courseId: string, lessonId: string) {
  const lesson = await getLessonById(lessonId);
  if (!lesson || lesson.courseId !== courseId) {
    throw new Error('Lesson not found in course.');
  }
  const isFree = Boolean(lesson.isFreePreview || lesson.isPreview);
  const enrolled = await hasCourseAccess(userId, courseId);
  if (!enrolled && !isFree) {
    throw new Error('FORBIDDEN: Active course enrollment required.');
  }
}

export async function getLessonWorkspaceStateAction(courseId: string, lessonId: string) {
  const user = await requireAuth();
  await assertLessonReadAccess(user.id, courseId, lessonId);

  const [noteState, resources, bookmarkedIds] = await Promise.all([
    getLessonNoteWithRevisions(user.id, lessonId),
    listLessonResources(lessonId, user.role === 'admin' || user.role === 'instructor'),
    getCourseBookmarks(user.id, courseId),
  ]);

  return {
    note: noteState.note,
    revisions: noteState.revisions,
    resources: resources.map((r) => ({
      id: r.id,
      lessonId: r.lessonId,
      courseId: r.courseId,
      title: r.title,
      fileUrl: `/api/learning/resources/${r.id}/download`,
      fileType: r.fileExtension,
      fileSizeMb: Number((r.fileSizeBytes / (1024 * 1024)).toFixed(2)),
    })),
    bookmarkedIds,
  };
}

export async function saveLessonNoteAction(
  courseId: string,
  lessonId: string,
  content: string,
  expectedVersion: number
) {
  const user = await requireAuth();
  await assertLessonReadAccess(user.id, courseId, lessonId);

  if (content.length > 20000) {
    return { success: false, conflict: false, error: 'Note exceeds 20,000 character limit.' };
  }

  const result = await saveLessonNoteOptimistic({
    userId: user.id,
    courseId,
    lessonId,
    content,
    expectedVersion,
  });

  if (result.conflict) {
    return {
      success: false,
      conflict: true,
      note: result.note,
      error: 'Note was updated in another session. Review the latest version before overwriting.',
    };
  }

  const refreshed = await getLessonNoteWithRevisions(user.id, lessonId);
  return {
    success: true,
    conflict: false,
    note: result.note,
    revisions: refreshed.revisions,
  };
}

export async function toggleLessonBookmarkAction(courseId: string, lessonId: string) {
  const user = await requireAuth();
  await assertLessonReadAccess(user.id, courseId, lessonId);

  const isBookmarked = await toggleLessonBookmark(user.id, courseId, lessonId);
  revalidatePath('/learning/bookmarks');
  revalidatePath(`/learning/courses/${courseId}`);
  return { success: true, isBookmarked };
}

export async function reconcileStorageCleanupAction() {
  const admin = await requireAdmin();
  return await processStorageCleanupQueue(`admin_${admin.id}`, 50);
}
