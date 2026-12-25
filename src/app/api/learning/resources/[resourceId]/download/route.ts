import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth/session';
import { requireCourseOwnership } from '@/lib/auth/authorization';
import { hasCourseAccess } from '@/lib/db';
import {
  getResourceWithPublicationContext,
  recordResourceDownloadAudit,
} from '@/lib/db/learning-workspace';
import { createSignedLearningResourceUrl } from '@/lib/storage/learning-storage';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ resourceId: string }> }
) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }
  const user = session.user;

  const { resourceId } = await context.params;
  const ctx = await getResourceWithPublicationContext(resourceId);
  if (!ctx) {
    return NextResponse.json({ error: 'Resource not found.' }, { status: 404 });
  }

  const { resource, lessonPublished, lessonFreePreview, coursePublished } = ctx;

  // Admins and assigned instructors may download unpublished drafts for QA
  let authorized = false;
  if (user.role === 'admin' || user.role === 'instructor') {
    try {
      await requireCourseOwnership(resource.courseId);
      authorized = true;
    } catch {
      authorized = false;
    }
  }

  // Students require full publication chain + active enrollment (or free preview)
  if (!authorized) {
    if (!resource.isPublished || !lessonPublished || !coursePublished) {
      return NextResponse.json({ error: 'Resource is not available.' }, { status: 403 });
    }
    const enrolled = await hasCourseAccess(user.id, resource.courseId);
    if (!enrolled && !lessonFreePreview) {
      return NextResponse.json(
        { error: 'Active course enrollment required to download this resource.' },
        { status: 403 }
      );
    }
    authorized = true;
  }

  if (!authorized) {
    return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
  }

  // Generate signed URL FIRST; only record download audit after storage succeeds
  let signedUrl: string;
  try {
    signedUrl = await createSignedLearningResourceUrl(
      resource.storagePath,
      resource.originalFilename,
      60
    );
  } catch {
    return NextResponse.json(
      { error: 'Unable to prepare download right now.' },
      { status: 502 }
    );
  }

  const ip =
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip') ||
    undefined;

  await recordResourceDownloadAudit({
    resourceId: resource.id,
    lessonId: resource.lessonId,
    courseId: resource.courseId,
    userId: user.id,
    ipAddress: ip,
  });

  const res = NextResponse.redirect(signedUrl, { status: 302 });
  res.headers.set('Cache-Control', 'no-store');
  res.headers.set('X-Content-Type-Options', 'nosniff');
  return res;
}
