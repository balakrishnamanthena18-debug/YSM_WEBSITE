import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { requireCourseOwnership } from '@/lib/auth/authorization';
import { getLessonById, logAuditAction } from '@/lib/db';
import {
  deleteLessonResourceRecord,
  enqueueFailedUploadCleanup,
  processStorageCleanupQueue,
  replaceLessonResourceRecord,
} from '@/lib/db/learning-workspace';
import {
  generateOpaqueResourcePath,
  uploadLearningResourceObject,
  validateLearningResourceFile,
} from '@/lib/storage/learning-storage';

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ lessonId: string; resourceId: string }> }
) {
  const { lessonId, resourceId } = await context.params;
  const operationId = `op_${crypto.randomUUID()}`;

  try {
    const lesson = await getLessonById(lessonId);
    if (!lesson) {
      return NextResponse.json({ error: 'Lesson not found.' }, { status: 404 });
    }

    const { user } = await requireCourseOwnership(lesson.courseId);

    const formData = await req.formData();
    const file = formData.get('file');
    const title = String(formData.get('title') || '').trim() || undefined;

    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Replacement file is required.' }, { status: 400 });
    }

    const buf = Buffer.from(await file.arrayBuffer());
    const validated = validateLearningResourceFile(buf, file.name, file.type);
    const storagePath = generateOpaqueResourcePath(validated.extension);

    await uploadLearningResourceObject(storagePath, buf, validated.canonicalMimeType);

    try {
      const { resource } = await replaceLessonResourceRecord({
        resourceId,
        lessonId: lesson.id,
        courseId: lesson.courseId,
        operationId,
        title,
        storagePath,
        originalFilename: file.name,
        mimeType: validated.canonicalMimeType,
        fileExtension: validated.extension,
        fileSizeBytes: buf.length,
        checksumSha256: validated.sha256,
        uploadedBy: user.id,
      });

      await logAuditAction(user.id, 'RESOURCE_REPLACED', 'LessonResource', resource.id, {
        courseId: lesson.courseId,
        lessonId: lesson.id,
        operationId,
      });

      // Best-effort immediate cleanup of queued old object
      await processStorageCleanupQueue(`api_${operationId}`, 5).catch(() => undefined);

      return NextResponse.json({ resource }, { status: 200 });
    } catch (dbErr) {
      await enqueueFailedUploadCleanup(operationId, storagePath).catch(() => undefined);
      throw dbErr;
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Replacement failed.';
    const status = msg.startsWith('FORBIDDEN')
      ? 403
      : msg.startsWith('NOT_FOUND')
      ? 404
      : msg.includes('UNAUTHORIZED')
      ? 401
      : 400;
    return NextResponse.json({ error: msg }, { status });
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ lessonId: string; resourceId: string }> }
) {
  const { lessonId, resourceId } = await context.params;
  const operationId = `op_${crypto.randomUUID()}`;

  try {
    const lesson = await getLessonById(lessonId);
    if (!lesson) {
      return NextResponse.json({ error: 'Lesson not found.' }, { status: 404 });
    }

    const { user } = await requireCourseOwnership(lesson.courseId);

    const result = await deleteLessonResourceRecord({
      resourceId,
      lessonId: lesson.id,
      courseId: lesson.courseId,
      operationId,
    });

    if (!result.deleted) {
      return NextResponse.json({ success: true, alreadyDeleted: true }, { status: 200 });
    }

    await logAuditAction(user.id, 'RESOURCE_DELETED', 'LessonResource', resourceId, {
      courseId: lesson.courseId,
      lessonId: lesson.id,
      operationId,
    });

    await processStorageCleanupQueue(`api_${operationId}`, 5).catch(() => undefined);

    return NextResponse.json({ success: true, alreadyDeleted: false }, { status: 200 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Deletion failed.';
    const status = msg.startsWith('FORBIDDEN') ? 403 : msg.includes('UNAUTHORIZED') ? 401 : 400;
    return NextResponse.json({ error: msg }, { status });
  }
}
