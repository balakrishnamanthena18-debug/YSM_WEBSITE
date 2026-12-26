import type { CourseSection, Lesson } from '@/lib/db/schema';

export const LESSON_WATCH_THRESHOLD_PERCENT = 80;

/**
 * Builds the authoritative ordered lesson list matching the syllabus module/lesson order:
 * 1. Sections sorted by displayOrder ascending.
 * 2. Lessons within each section sorted by displayOrder ascending, then position ascending.
 * 3. Any lessons not matching a section appended deterministically at the end.
 */
export function buildOrderedLessons(
  sections: Pick<CourseSection, 'id' | 'displayOrder'>[],
  lessons: Lesson[]
): Lesson[] {
  const sortedSections = [...sections].sort((a, b) => a.displayOrder - b.displayOrder);
  const seen = new Set<string>();
  const ordered: Lesson[] = [];

  for (const section of sortedSections) {
    const sectionLessons = lessons
      .filter((l) => l.sectionId === section.id && !seen.has(l.id))
      .sort((a, b) => {
        const orderDiff = (a.displayOrder ?? 0) - (b.displayOrder ?? 0);
        if (orderDiff !== 0) return orderDiff;
        return (a.position ?? 0) - (b.position ?? 0);
      });

    for (const lesson of sectionLessons) {
      seen.add(lesson.id);
      ordered.push(lesson);
    }
  }

  // Append any unsectioned/orphan lessons deterministically without duplicating
  const remaining = lessons
    .filter((l) => !seen.has(l.id))
    .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0));

  for (const lesson of remaining) {
    seen.add(lesson.id);
    ordered.push(lesson);
  }

  return ordered;
}

export function getLessonNavigation(orderedLessons: Lesson[], activeLessonId: string) {
  if (orderedLessons.length === 0) {
    return {
      activeLesson: undefined,
      activeIndex: -1,
      prevLesson: null,
      nextLesson: null,
    };
  }

  const foundIndex = orderedLessons.findIndex((l) => l.id === activeLessonId);
  const activeIndex = foundIndex >= 0 ? foundIndex : 0;
  const activeLesson = orderedLessons[activeIndex];
  const prevLesson = activeIndex > 0 ? orderedLessons[activeIndex - 1] : null;
  const nextLesson =
    activeIndex < orderedLessons.length - 1 ? orderedLessons[activeIndex + 1] : null;

  return {
    activeLesson,
    activeIndex,
    prevLesson,
    nextLesson,
  };
}

export function getLessonCompletionState(params: {
  durationSeconds?: number;
  verifiedWatchSeconds: number;
  isCompleted: boolean;
  isRequired: boolean;
}) {
  const authoritativeDuration = Math.max(1, params.durationSeconds || 60);
  const verifiedSeconds = Math.max(
    0,
    Math.min(authoritativeDuration, Math.floor(params.verifiedWatchSeconds || 0))
  );
  const thresholdSeconds = (authoritativeDuration * LESSON_WATCH_THRESHOLD_PERCENT) / 100;
  const verifiedPercent = params.isCompleted
    ? 100
    : Math.min(100, Math.floor((verifiedSeconds / authoritativeDuration) * 100));
  const remainingSeconds = params.isCompleted
    ? 0
    : Math.max(0, Math.ceil(thresholdSeconds - verifiedSeconds));
  const isThresholdMet =
    params.isCompleted || !params.isRequired || verifiedSeconds >= thresholdSeconds;

  return {
    authoritativeDuration,
    verifiedSeconds,
    thresholdSeconds,
    verifiedPercent,
    remainingSeconds,
    isThresholdMet,
  };
}

export function getDurationMismatchStatus(
  configuredDurationSeconds: number,
  reportedYoutubeDurationSeconds?: number
): {
  status: 'unavailable' | 'equal' | 'shorter' | 'longer';
  configuredDuration: number;
  reportedDuration: number | null;
  diffSeconds: number;
  blocks80PercentThreshold: boolean;
} {
  const configuredDuration = Math.max(1, Math.floor(configuredDurationSeconds || 60));
  if (
    typeof reportedYoutubeDurationSeconds !== 'number' ||
    !Number.isFinite(reportedYoutubeDurationSeconds) ||
    reportedYoutubeDurationSeconds <= 0
  ) {
    return {
      status: 'unavailable',
      configuredDuration,
      reportedDuration: null,
      diffSeconds: 0,
      blocks80PercentThreshold: false,
    };
  }

  const reportedDuration = Math.floor(reportedYoutubeDurationSeconds);
  const diffSeconds = reportedDuration - configuredDuration;

  if (Math.abs(diffSeconds) <= 5) {
    return {
      status: 'equal',
      configuredDuration,
      reportedDuration,
      diffSeconds,
      blocks80PercentThreshold: false,
    };
  }

  const requiredSeconds = (configuredDuration * LESSON_WATCH_THRESHOLD_PERCENT) / 100;
  return {
    status: diffSeconds < 0 ? 'shorter' : 'longer',
    configuredDuration,
    reportedDuration,
    diffSeconds,
    blocks80PercentThreshold: reportedDuration < requiredSeconds,
  };
}
