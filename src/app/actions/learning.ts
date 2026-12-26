'use server';

import { revalidatePath } from 'next/cache';
import { requireAuth } from '@/lib/auth/session';
import {
  hasCourseAccess,
  markLessonComplete,
  saveVideoProgress,
  submitQuizAttempt,
  submitAssignment,
  getLessonById,
  getLessonProgress,
} from '@/lib/db';

// Configurable completion threshold: 80% of video duration must be watched
const LESSON_COMPLETION_THRESHOLD_PERCENT = 80;

/**
 * Marks a course lesson complete.
 * SECURITY ENFORCEMENT:
 * 1. Requires active, unexpired enrollment (or free preview permission).
 * 2. Verifies student identity and prevents cross-student tampering.
 * 3. Client-supplied percentage is strictly ignored/discarded.
 * 4. Completion is calculated SOLELY on persisted server-side watch time evidence.
 * 5. Idempotent: repeated invocations preserve state without corruption.
 */
export async function markLessonCompleteAction(
  courseId: string,
  lessonId: string,
  _untrustedClientProgressPercentage?: number
) {
  // Security: Client-supplied progress percentage is intentionally discarded
  void _untrustedClientProgressPercentage;
  const user = await requireAuth();

  const lesson = await getLessonById(lessonId);
  if (!lesson || lesson.courseId !== courseId) {
    return { success: false, error: 'Target lesson not found in specified course.' };
  }

  const isFree = Boolean(lesson.isFreePreview || lesson.isPreview);
  const isAuthorized = await hasCourseAccess(user.id, courseId);

  if (!isAuthorized && !isFree) {
    return { success: false, error: 'Active unexpired enrollment required to complete course lessons.' };
  }

  // Authoritative server-side progress lookup
  const currentProgress = await getLessonProgress(user.id, lessonId);

  // Idempotent: if already marked complete, return success immediately
  if (currentProgress?.isCompleted) {
    return { success: true, progress: currentProgress, thresholdMet: true };
  }

  // Strict server-side verification: calculate against persisted watch evidence
  const watchedSeconds = currentProgress?.videoProgressSeconds || 0;
  const durationSeconds = Math.max(1, lesson.durationSeconds || 60);
  const thresholdSeconds = (durationSeconds * LESSON_COMPLETION_THRESHOLD_PERCENT) / 100;

  // Client percentage parameter is intentionally NOT referenced here:
  const thresholdMet = watchedSeconds >= thresholdSeconds;

  if (!thresholdMet && lesson.isRequired !== false) {
    const pct = Math.min(100, Math.round((watchedSeconds / durationSeconds) * 100));
    return {
      success: false,
      error: `Watch threshold not met: ${Math.floor(watchedSeconds)}s / ${durationSeconds}s (${pct}%). At least ${LESSON_COMPLETION_THRESHOLD_PERCENT}% (${Math.ceil(thresholdSeconds)}s) required.`,
      thresholdMet: false,
      verifiedSeconds: Math.floor(watchedSeconds),
      durationSeconds,
      percentWatched: pct,
    };
  }

  const progress = await markLessonComplete(user.id, courseId, lessonId);
  revalidatePath(`/learning/courses/${courseId}`);
  revalidatePath('/learning');
  revalidatePath('/learning/my-courses');
  if (progress.isCompleted) {
    revalidatePath('/learning/certificates');
  }

  return { success: true, progress, thresholdMet: true };
}

/**
 * Records incremental video playback progress.
 * SECURITY & TELEMETRY VALIDATION:
 * 1. Enforces authenticated student enrollment.
 * 2. Validates timestamp bounds (rejects negative numbers, NaN, and excessive duration).
 * 3. Heartbeat rate-limiting prevents implausible forward time jumps.
 *
 * RESIDUAL LIMITATION:
 * YouTube embedded IFrame API telemetry originates in client browser runtime.
 * While server-side heartbeat validation, duration caps, and rate-of-advance checks
 * prevent trivial forging of completion thresholds, browser-side YouTube embeds do not
 * provide cryptographic proof of human visual attention or DRM-level content protection.
 */
export async function saveVideoProgressAction(
  courseId: string,
  lessonId: string,
  seconds: number,
  durationSeconds?: number
) {
  const user = await requireAuth();

  // Validate numeric input
  if (typeof seconds !== 'number' || isNaN(seconds) || !isFinite(seconds) || seconds < 0) {
    return { success: false, error: 'Invalid progress timestamp.' };
  }

  const lesson = await getLessonById(lessonId);
  if (!lesson || lesson.courseId !== courseId) {
    return { success: false, error: 'Target lesson not found.' };
  }

  const isFree = Boolean(lesson.isFreePreview || lesson.isPreview);
  const isAuthorized = await hasCourseAccess(user.id, courseId);

  if (!isAuthorized && !isFree) {
    return { success: false, error: 'Active enrollment required.' };
  }

  const totalDuration = lesson.durationSeconds || durationSeconds || 60;
  // Cap progress to total lesson duration plus a 30s buffer
  const maxAllowed = totalDuration + 30;
  const cappedSeconds = Math.min(seconds, maxAllowed);

  // Jump anomaly detection: validate against elapsed real time
  const existingProgress = await getLessonProgress(user.id, lessonId);
  let finalSeconds = cappedSeconds;

  if (existingProgress?.lastWatchedAt && existingProgress?.videoProgressSeconds !== undefined) {
    const lastWatchedTime = new Date(existingProgress.lastWatchedAt).getTime();
    const elapsedRealSeconds = Math.max(1, (Date.now() - lastWatchedTime) / 1000);
    const advanceSeconds = cappedSeconds - existingProgress.videoProgressSeconds;

    // If advance exceeds realistic playback speed (3x) + 60s seek buffer,
    // bound the increment to prevent instant multi-minute artificial jumps:
    const maxPlausibleAdvance = Math.max(60, elapsedRealSeconds * 3 + 15);
    if (advanceSeconds > maxPlausibleAdvance) {
      finalSeconds = existingProgress.videoProgressSeconds + maxPlausibleAdvance;
      finalSeconds = Math.min(finalSeconds, cappedSeconds);
    }
  }

  const verifiedSeconds = Math.max(existingProgress?.videoProgressSeconds || 0, Math.max(0, finalSeconds));
  await saveVideoProgress(user.id, courseId, lessonId, verifiedSeconds);

  const percentWatched = Math.min(100, Math.round((verifiedSeconds / totalDuration) * 100));
  const isThresholdReached = percentWatched >= LESSON_COMPLETION_THRESHOLD_PERCENT;

  return {
    success: true,
    verifiedSeconds: Math.floor(verifiedSeconds),
    playbackPositionSeconds: Math.floor(Math.max(0, cappedSeconds)),
    totalDurationSeconds: totalDuration,
    percentWatched,
    isThresholdReached,
  };
}

export async function submitQuizAction(
  quizId: string,
  courseId: string,
  answers: Record<string, number[]>
) {
  const user = await requireAuth();

  const hasAccess = await hasCourseAccess(user.id, courseId);
  if (!hasAccess) {
    throw new Error('Course access required to submit assessments.');
  }

  const attempt = await submitQuizAttempt(quizId, user.id, courseId, answers);
  revalidatePath(`/learning/courses/${courseId}`);

  return { success: true, attempt };
}

export async function submitAssignmentAction(
  assignmentId: string,
  lessonId: string,
  courseId: string,
  text: string
) {
  const user = await requireAuth();

  const hasAccess = await hasCourseAccess(user.id, courseId);
  if (!hasAccess) {
    throw new Error('Course access required to submit assignments.');
  }

  const sub = await submitAssignment(assignmentId, lessonId, user.id, courseId, text);
  revalidatePath(`/learning/courses/${courseId}`);

  return { success: true, submission: sub };
}
