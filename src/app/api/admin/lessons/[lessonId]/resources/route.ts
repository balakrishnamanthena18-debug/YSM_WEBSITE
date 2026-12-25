import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { requireCourseOwnership } from '@/lib/auth/authorization';
import { getLessonById, logAuditAction } from '@/lib/db';
import {
  createLessonResourceRecord,
  enqueueFailedUploadCleanup,
  findResourceByIdempotencyKey,
} from '@/lib/db/learning-workspace';
import {
  generateOpaqueResourcePath,
  uploadLearningResourceObject,
  validateLearningResourceFile,
} from '@/lib/storage/learning-storage';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ lessonId: string }> }
) {
  const { lessonId } = await context.params;
  const operationId = `op_${crypto.randomUUID()}`;

  try {
    const lesson = await getLessonById(lessonId);
    if (!lesson) {
      return NextResponse.json({ error: 'Lesson not found.' }, { status: 404 });
    }

    const { user } = await requireCourseOwnership(lesson.courseId);

    const idempotencyKey = req.headers.get('idempotency-key')?.trim() || undefined;
    if (idempotencyKey) {
      const existing = await findResourceByIdempotencyKey(idempotencyKey);
      if (existing) {
        return NextResponse.json({ resource: existing, idempotentReplay: true }, { status: 200 });
      }
    }

    const formData = await req.formData();
    const file = formData.get('file');
    const title = String(formData.get('title') || '').trim();
    const description = String(formData.get('description') || '').trim() || undefined;

    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Resource file is required.' }, { status: 400 });
    }
    if (title.length < 2 || title.length > 200) {
      return NextResponse.json(
        { error: 'Resource title must be between 2 and 200 characters.' },
        { status: 400 }
      );
    }

    const buf = Buffer.from(await file.arrayBuffer());
    const validated = validateLearningResourceFile(buf, file.name, file.type);
    const storagePath = generateOpaqueResourcePath(validated.extension);

    await uploadLearningResourceObject(storagePath, buf, validated.canonicalMimeType);

    try {
      const { resource, created } = await createLessonResourceRecord({
        lessonId: lesson.id,
        courseId: lesson.courseId,
        idempotencyKey,
        title,
        description,
        storagePath,
        originalFilename: file.name,
        mimeType: validated.canonicalMimeType,
        fileExtension: validated.extension,
        fileSizeBytes: buf.length,
        checksumSha256: validated.sha256,
        uploadedBy: user.id,
      });

      if (created) {
        await logAuditAction(user.id, 'RESOURCE_UPLOADED', 'LessonResource', resource.id, {
          courseId: lesson.courseId,
          lessonId: lesson.id,
          extension: validated.extension,
          sizeBytes: buf.length,
          operationId,
        });
      }

      return NextResponse.json({ resource, created }, { status: created ? 201 : 200 });
    } catch (dbErr) {
      await enqueueFailedUploadCleanup(operationId, storagePath).catch(() => undefined);
      throw dbErr;
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Upload failed.';
    const status = msg.startsWith('FORBIDDEN') ? 403 : msg.includes('UNAUTHORIZED') ? 401 : 400;
    return NextResponse.json({ error: msg }, { status });
  }
}
