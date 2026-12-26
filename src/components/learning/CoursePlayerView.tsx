'use client';

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  buildOrderedLessons,
  getLessonCompletionState,
  getLessonNavigation,
} from '@/lib/learning/player-navigation';
import {
  Course,
  CourseSection,
  Lesson,
  LessonProgress,
  CourseProgress,
  Quiz,
  Assignment,
  LessonResource,
} from '@/lib/db/schema';
import {
  markLessonCompleteAction,
  saveVideoProgressAction,
  submitQuizAction,
  submitAssignmentAction,
} from '@/app/actions/learning';
import {
  getLessonWorkspaceStateAction,
  saveLessonNoteAction,
  toggleLessonBookmarkAction,
} from '@/app/actions/learning-workspace';

declare global {
  interface Window {
    onYouTubeIframeAPIReady?: () => void;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    YT?: any;
  }
}

interface CoursePlayerViewProps {
  course: Course;
  sections: CourseSection[];
  lessons: Lesson[];
  initialLessonProgress: LessonProgress[];
  initialCourseProgress?: CourseProgress;
  quizzes: Quiz[];
  assignments: Assignment[];
  resources?: LessonResource[];
  initialLessonId?: string;
  initialBookmarkedIds?: string[];
  userId: string;
  isEnrolled?: boolean;
}

type WorkspaceTab = 'overview' | 'notes' | 'resources' | 'assignments' | 'qa';

const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2] as const;

function formatSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function formatReadableDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.ceil(totalSeconds || 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}h ${mins}m ${secs}s`;
  }
  if (mins > 0) {
    return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
  }
  return `${secs}s`;
}

function getLessonTypeLabel(type?: string): string {
  switch (type) {
    case 'text':
      return 'Article';
    case 'pdf':
      return 'PDF';
    case 'quiz':
      return 'Quiz';
    case 'assignment':
      return 'Assignment';
    default:
      return 'Video';
  }
}

export function CoursePlayerView({
  course,
  sections,
  lessons,
  initialLessonProgress,
  initialCourseProgress,
  quizzes,
  assignments,
  resources = [],
  initialLessonId,
  initialBookmarkedIds = [],
  isEnrolled = true,
}: CoursePlayerViewProps) {
  const router = useRouter();
  const orderedSections = useMemo(
    () => [...sections].sort((a, b) => a.displayOrder - b.displayOrder),
    [sections]
  );
  const orderedLessons = useMemo(
    () => buildOrderedLessons(orderedSections, lessons),
    [orderedSections, lessons]
  );

  const [activeLessonId, setActiveLessonId] = useState<string>(
    (initialLessonId && orderedLessons.some((l) => l.id === initialLessonId) ? initialLessonId : undefined) ||
      (initialCourseProgress?.lastLessonId &&
      orderedLessons.some((l) => l.id === initialCourseProgress.lastLessonId)
        ? initialCourseProgress.lastLessonId
        : undefined) ||
      orderedLessons[0]?.id ||
      ''
  );
  const [completedLessonIds, setCompletedLessonIds] = useState<string[]>(
    initialLessonProgress.filter((p) => p.isCompleted).map((p) => p.lessonId)
  );
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [markingComplete, setMarkingComplete] = useState(false);
  const [completionError, setCompletionError] = useState<string | null>(null);
  const [completionNotice, setCompletionNotice] = useState<string | null>(null);
  const [videoPlaybackError, setVideoPlaybackError] = useState<string | null>(null);

  // Separate server-verified watch seconds from current playback position
  const [verifiedSecondsMap, setVerifiedSecondsMap] = useState<Record<string, number>>(() => {
    const initial: Record<string, number> = {};
    for (const lp of initialLessonProgress) {
      initial[lp.lessonId] = Math.max(0, Math.floor(lp.videoProgressSeconds || 0));
    }
    return initial;
  });
  const [playbackPositionMap, setPlaybackPositionMap] = useState<Record<string, number>>(() => {
    const initial: Record<string, number> = {};
    for (const lp of initialLessonProgress) {
      initial[lp.lessonId] = Math.max(0, Math.floor(lp.videoProgressSeconds || 0));
    }
    return initial;
  });

  // Playback speed & collapsible modules
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});

  // Persistent personal notes (optimistic concurrency) & bookmarks
  const [personalNote, setPersonalNote] = useState<string>('');
  const [noteVersion, setNoteVersion] = useState<number>(0);
  const [noteSaving, setNoteSaving] = useState<boolean>(false);
  const [noteSavedAt, setNoteSavedAt] = useState<string | null>(null);
  const [noteConflict, setNoteConflict] = useState<{ latestContent: string; latestVersion: number } | null>(null);
  const [noteRevisions, setNoteRevisions] = useState<Array<{ id: string; version: number; content: string; createdAt: string }>>([]);
  const [showNoteHistory, setShowNoteHistory] = useState<boolean>(false);
  const [bookmarkedLessonIds, setBookmarkedLessonIds] = useState<string[]>(initialBookmarkedIds);
  const [showBookmarksOnly, setShowBookmarksOnly] = useState(false);
  const noteSaveTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Quiz & assignment state
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number[]>>({});
  const [quizResult, setQuizResult] = useState<{
    passed: boolean;
    score: number;
    total: number;
    percentage: number;
  } | null>(null);
  const [submittingQuiz, setSubmittingQuiz] = useState(false);
  const [assignmentText, setAssignmentText] = useState('');
  const [assignmentStatus, setAssignmentStatus] = useState<string | null>(null);
  const [submittingAssignment, setSubmittingAssignment] = useState(false);

  // Q&A / issue report state (routes to support without fabricating DB threads)
  const [issueSummary, setIssueSummary] = useState('');

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const playerRef = useRef<any>(null);
  const trackingIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const lastSavedTimeRef = useRef<number>(-1);

  const { activeLesson, prevLesson, nextLesson } = useMemo(
    () => getLessonNavigation(orderedLessons, activeLessonId),
    [orderedLessons, activeLessonId]
  );
  const activeSection = useMemo(
    () => sections.find((s) => s.id === activeLesson?.sectionId),
    [sections, activeLesson]
  );
  const currentQuiz = useMemo(
    () => quizzes.find((q) => q.lessonId === activeLesson?.id),
    [quizzes, activeLesson]
  );
  const currentAssignment = useMemo(
    () => assignments.find((a) => a.lessonId === activeLesson?.id),
    [assignments, activeLesson]
  );
  const lessonResources = useMemo(
    () => resources.filter((r) => r.lessonId === activeLesson?.id),
    [resources, activeLesson]
  );

  // Course completion calculated strictly from completed required lessons
  const requiredLessons = useMemo(() => {
    const req = orderedLessons.filter((l) => l.isRequired !== false);
    return req.length > 0 ? req : orderedLessons;
  }, [orderedLessons]);
  const requiredLessonIdSet = useMemo(
    () => new Set(requiredLessons.map((l) => l.id)),
    [requiredLessons]
  );
  const completedRequiredCount = useMemo(
    () => completedLessonIds.filter((id) => requiredLessonIdSet.has(id)).length,
    [completedLessonIds, requiredLessonIdSet]
  );
  const totalRequiredCount = requiredLessons.length;
  const courseProgressPercentage = Math.round(
    (completedRequiredCount / Math.max(totalRequiredCount, 1)) * 100
  );

  // Active lesson entitlement & verified watch metrics
  const isLessonPreview = Boolean(activeLesson?.isFreePreview || activeLesson?.isPreview);
  const isLessonAccessible = isEnrolled || isLessonPreview;
  const isLessonCompleted = Boolean(activeLesson && completedLessonIds.includes(activeLesson.id));
  const currentPlaybackPosition = activeLesson ? playbackPositionMap[activeLesson.id] || 0 : 0;
  const isRequiredLesson = activeLesson ? activeLesson.isRequired !== false : true;
  const {
    authoritativeDuration,
    verifiedSeconds: verifiedWatchSeconds,
    verifiedPercent: verifiedWatchPercent,
    remainingSeconds: remainingWatchSeconds,
    isThresholdMet: canMarkComplete,
  } = getLessonCompletionState({
    durationSeconds: activeLesson?.durationSeconds,
    verifiedWatchSeconds: activeLesson ? verifiedSecondsMap[activeLesson.id] || 0 : 0,
    isCompleted: isLessonCompleted,
    isRequired: isRequiredLesson,
  });

  // Load persistent note, revisions, and bookmarks from PostgreSQL for active lesson
  useEffect(() => {
    if (!activeLesson || !isLessonAccessible) return;
    let cancelled = false;
    setNoteConflict(null);
    setShowNoteHistory(false);

    getLessonWorkspaceStateAction(course.id, activeLesson.id)
      .then((state) => {
        if (cancelled) return;
        setPersonalNote(state.note?.content || '');
        setNoteVersion(state.note?.version || 0);
        setNoteRevisions(state.revisions || []);
        setNoteSavedAt(
          state.note?.updatedAt
            ? new Date(state.note.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            : null
        );
        if (Array.isArray(state.bookmarkedIds)) {
          setBookmarkedLessonIds(state.bookmarkedIds);
        }
      })
      .catch(() => {
        // ignore unauthorized preview errors
      });

    return () => {
      cancelled = true;
    };
  }, [course.id, activeLesson, isLessonAccessible]);

  // Ensure active lesson's section is expanded when switching lessons
  useEffect(() => {
    if (activeLesson?.sectionId) {
      setCollapsedSections((prev) =>
        prev[activeLesson.sectionId] ? { ...prev, [activeLesson.sectionId]: false } : prev
      );
    }
  }, [activeLesson?.sectionId]);

  const handleSavePersonalNote = (text: string) => {
    setPersonalNote(text);
    if (!activeLesson || !isLessonAccessible) return;

    if (noteSaveTimerRef.current) {
      clearTimeout(noteSaveTimerRef.current);
    }

    const expectedVersion = noteVersion;
    noteSaveTimerRef.current = setTimeout(async () => {
      setNoteSaving(true);
      try {
        const res = await saveLessonNoteAction(course.id, activeLesson.id, text, expectedVersion);
        if (res.conflict && res.note) {
          setNoteConflict({
            latestContent: res.note.content,
            latestVersion: res.note.version,
          });
        } else if (res.success && res.note) {
          setNoteConflict(null);
          setNoteVersion(res.note.version);
          if (res.revisions) setNoteRevisions(res.revisions);
          setNoteSavedAt(
            new Date(res.note.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          );
        }
      } catch {
        // ignore transient errors
      } finally {
        setNoteSaving(false);
      }
    }, 800);
  };

  const toggleBookmark = async (lessonId: string) => {
    if (!isLessonAccessible) return;
    try {
      const res = await toggleLessonBookmarkAction(course.id, lessonId);
      if (res.success) {
        setBookmarkedLessonIds((prev) =>
          res.isBookmarked
            ? Array.from(new Set([...prev, lessonId]))
            : prev.filter((id) => id !== lessonId)
        );
      }
    } catch {
      // ignore
    }
  };

  // Sync playback position locally and persist server-verified watch time
  const handleSaveProgress = useCallback(
    async (currentTime: number, ytDuration?: number, force = false) => {
      if (!activeLesson || !isLessonAccessible) return;
      const targetLessonId = activeLesson.id;
      const fallbackDuration = activeLesson.durationSeconds;

      const safePosition = Math.max(0, Math.floor(currentTime));
      setPlaybackPositionMap((prev) => ({
        ...prev,
        [targetLessonId]: safePosition,
      }));

      if (!force && lastSavedTimeRef.current >= 0 && Math.abs(currentTime - lastSavedTimeRef.current) < 3) {
        return;
      }
      lastSavedTimeRef.current = currentTime;

      try {
        const res = await saveVideoProgressAction(
          course.id,
          targetLessonId,
          currentTime,
          ytDuration || fallbackDuration
        );
        if (res?.success && typeof res.verifiedSeconds === 'number') {
          setVerifiedSecondsMap((prev) => ({
            ...prev,
            [targetLessonId]: Math.max(prev[targetLessonId] || 0, res.verifiedSeconds || 0),
          }));
        }
      } catch (err) {
        console.error('Failed to sync video progress:', err);
      }
    },
    [activeLesson, course.id, isLessonAccessible]
  );

  const changeActiveLesson = (lessonId: string) => {
    if (lessonId === activeLesson?.id) return;
    if (trackingIntervalRef.current) {
      clearInterval(trackingIntervalRef.current);
      trackingIntervalRef.current = null;
    }
    if (playerRef.current && typeof playerRef.current.getCurrentTime === 'function') {
      try {
        const current = playerRef.current.getCurrentTime();
        const duration = playerRef.current.getDuration?.() || activeLesson?.durationSeconds;
        if (typeof current === 'number' && !Number.isNaN(current)) {
          void handleSaveProgress(current, duration, true);
        }
      } catch {
        // ignore if player not ready
      }
    }
    lastSavedTimeRef.current = -1;
    setActiveLessonId(lessonId);
    setQuizResult(null);
    setCompletionError(null);
    setCompletionNotice(null);
    setVideoPlaybackError(null);
    setAssignmentStatus(null);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('lessonId', lessonId);
      window.history.replaceState(null, '', url.toString());
    }
  };

  // Initialize YouTube IFrame API player and resume from last verified position
  useEffect(() => {
    if (!activeLesson || !isLessonAccessible || !activeLesson.videoId) {
      return;
    }

    let isMounted = true;
    const resumeSeconds =
      verifiedSecondsMap[activeLesson.id] &&
      verifiedSecondsMap[activeLesson.id] > 3 &&
      verifiedSecondsMap[activeLesson.id] < Math.max(1, activeLesson.durationSeconds - 5)
        ? verifiedSecondsMap[activeLesson.id]
        : 0;

    const cleanupTracking = () => {
      if (trackingIntervalRef.current) {
        clearInterval(trackingIntervalRef.current);
        trackingIntervalRef.current = null;
      }
    };

    const initPlayer = () => {
      if (!window.YT || !window.YT.Player) return;
      const container = document.getElementById('ysm-yt-player-container');
      if (!container || !isMounted) return;

      try {
        if (playerRef.current && typeof playerRef.current.destroy === 'function') {
          playerRef.current.destroy();
        }

        playerRef.current = new window.YT.Player('ysm-yt-player-container', {
          videoId: activeLesson.videoId,
          playerVars: {
            autoplay: 0,
            enablejsapi: 1,
            rel: 0,
            modestbranding: 1,
            playsinline: 1,
            start: resumeSeconds > 0 ? Math.floor(resumeSeconds) : undefined,
            origin: typeof window !== 'undefined' ? window.location.origin : undefined,
          },
          events: {
            onReady: () => {
              if (!isMounted || !playerRef.current) return;
              if (typeof playerRef.current.setPlaybackRate === 'function') {
                try {
                  playerRef.current.setPlaybackRate(playbackRate);
                } catch {
                  // ignore unsupported playback rate
                }
              }
            },
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            onStateChange: (event: any) => {
              if (!isMounted) return;
              const YTState = window.YT.PlayerState;

              if (event.data === YTState.PLAYING) {
                cleanupTracking();
                trackingIntervalRef.current = setInterval(() => {
                  if (playerRef.current && typeof playerRef.current.getCurrentTime === 'function') {
                    const current = playerRef.current.getCurrentTime();
                    const duration = playerRef.current.getDuration() || activeLesson.durationSeconds;
                    handleSaveProgress(current, duration);
                  }
                }, 2000);
              } else if (
                event.data === YTState.PAUSED ||
                event.data === YTState.BUFFERING ||
                event.data === YTState.ENDED
              ) {
                cleanupTracking();
                if (playerRef.current && typeof playerRef.current.getCurrentTime === 'function') {
                  const current =
                    event.data === YTState.ENDED
                      ? playerRef.current.getDuration() || activeLesson.durationSeconds
                      : playerRef.current.getCurrentTime();
                  const duration = playerRef.current.getDuration() || activeLesson.durationSeconds;
                  handleSaveProgress(current, duration, true);
                }
              }
            },
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            onError: (event: any) => {
              console.warn('YouTube Player Event Error:', event.data);
              setVideoPlaybackError(
                'This video may have embedding restrictions or is temporarily unavailable directly in the portal.'
              );
            },
          },
        });
      } catch (err) {
        console.error('Failed to instantiate YouTube player:', err);
      }
    };

    if (typeof window !== 'undefined' && !window.YT) {
      const existingScript = document.getElementById('youtube-iframe-api-script');
      if (!existingScript) {
        const tag = document.createElement('script');
        tag.id = 'youtube-iframe-api-script';
        tag.src = 'https://www.youtube.com/iframe_api';
        const firstScriptTag = document.getElementsByTagName('script')[0];
        firstScriptTag?.parentNode?.insertBefore(tag, firstScriptTag);
      }

      window.onYouTubeIframeAPIReady = () => {
        if (isMounted) initPlayer();
      };
    } else {
      initPlayer();
    }

    const handleVisibilityChange = () => {
      if (document.hidden) {
        cleanupTracking();
        if (playerRef.current && typeof playerRef.current.getCurrentTime === 'function') {
          try {
            const current = playerRef.current.getCurrentTime();
            const duration = playerRef.current.getDuration?.() || activeLesson.durationSeconds;
            if (typeof current === 'number' && !Number.isNaN(current)) {
              void handleSaveProgress(current, duration, true);
            }
          } catch {
            // ignore
          }
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      isMounted = false;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      cleanupTracking();
      if (playerRef.current && typeof playerRef.current.destroy === 'function') {
        try {
          playerRef.current.destroy();
        } catch {
          // ignore cleanup errors
        }
        playerRef.current = null;
      }
    };
    // Intentionally exclude verifiedSecondsMap and playbackRate from re-creating the player
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeLessonId, isLessonAccessible, handleSaveProgress]);

  const handlePlaybackRateChange = (rate: number) => {
    setPlaybackRate(rate);
    if (playerRef.current && typeof playerRef.current.setPlaybackRate === 'function') {
      try {
        playerRef.current.setPlaybackRate(rate);
      } catch {
        // ignore if player not ready
      }
    }
  };

  const handleToggleComplete = async () => {
    if (!activeLesson) return;
    setMarkingComplete(true);
    setCompletionError(null);
    setCompletionNotice(null);

    try {
      const res = await markLessonCompleteAction(course.id, activeLesson.id);

      if (res.success) {
        if (!completedLessonIds.includes(activeLesson.id)) {
          setCompletedLessonIds((prev) => [...prev, activeLesson.id]);
        }
        setCompletionNotice('Progress saved — lesson marked complete.');
        router.refresh();
      } else if (res.error) {
        setCompletionError(res.error);
        if (typeof res.verifiedSeconds === 'number') {
          setVerifiedSecondsMap((prev) => ({
            ...prev,
            [activeLesson.id]: res.verifiedSeconds!,
          }));
        }
      }
    } catch (e: unknown) {
      console.error('Failed to mark lesson complete:', e);
      setCompletionError(e instanceof Error ? e.message : 'Failed to update lesson status.');
    } finally {
      setMarkingComplete(false);
    }
  };

  const handleSelectQuizOption = (questionId: string, optionIndex: number, isMulti: boolean) => {
    setQuizAnswers((prev) => {
      const current = prev[questionId] || [];
      if (isMulti) {
        return {
          ...prev,
          [questionId]: current.includes(optionIndex)
            ? current.filter((i) => i !== optionIndex)
            : [...current, optionIndex],
        };
      }
      return {
        ...prev,
        [questionId]: [optionIndex],
      };
    });
  };

  const handleQuizSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentQuiz || !activeLesson) return;
    setSubmittingQuiz(true);
    try {
      const res = await submitQuizAction(currentQuiz.id, course.id, quizAnswers);
      if (res.success && res.attempt) {
        setQuizResult({
          passed: res.attempt.passed,
          score: res.attempt.score,
          total: res.attempt.totalPoints,
          percentage: res.attempt.percentage,
        });
        if (res.attempt.passed && !completedLessonIds.includes(activeLesson.id)) {
          await handleToggleComplete();
        }
      }
    } catch (e) {
      console.error('Quiz submission failed:', e);
    } finally {
      setSubmittingQuiz(false);
    }
  };

  const handleAssignmentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentAssignment || !activeLesson || !assignmentText.trim()) return;
    setSubmittingAssignment(true);
    setAssignmentStatus(null);
    try {
      const res = await submitAssignmentAction(
        currentAssignment.id,
        activeLesson.id,
        course.id,
        assignmentText.trim()
      );
      if (res.success) {
        setAssignmentStatus('Assignment submitted for faculty review.');
        setAssignmentText('');
      }
    } catch (err) {
      setAssignmentStatus(
        err instanceof Error ? err.message : 'Unable to submit assignment right now.'
      );
    } finally {
      setSubmittingAssignment(false);
    }
  };

  const isBookmarked = activeLesson ? bookmarkedLessonIds.includes(activeLesson.id) : false;

  return (
    <div className="bg-[#F7F8FA] text-[#172B3A] min-h-screen flex flex-col overflow-x-hidden">
      {/* Course Information Bar */}
      <div className="bg-white border-b border-[#E2E8F0]">
        <div className="max-w-[1440px] mx-auto w-full px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <Link
              href="/learning/my-courses"
              className="text-[#64748B] hover:text-[#102B46] p-1.5 rounded-lg hover:bg-[#F1F5F9] transition-colors shrink-0"
              title="Return to My Courses"
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path d="M19 12H5" />
                <path d="m12 19-7-7 7-7" />
              </svg>
            </Link>
            <div className="min-w-0">
              <span className="text-[11px] font-mono uppercase tracking-wider text-[#168C83] font-bold block truncate">
                {course.categoryName} &bull; {course.title}
              </span>
              <h1 className="text-sm sm:text-base font-bold text-[#102B46] truncate">
                {activeLesson?.title || 'Course Lecture'}
              </h1>
            </div>
          </div>

          {/* Course Completion Counter (required lessons) */}
          <div className="flex items-center gap-3 shrink-0">
            {isEnrolled && courseProgressPercentage >= 100 && (
              <Link
                href="/learning/certificates"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#EBF7F5] text-[#176B68] border border-[#16B6B8]/40 text-[11px] font-bold hover:bg-[#DDF2EE] transition-colors"
              >
                <span>View Certificate</span>
              </Link>
            )}
            <div
              className="text-right"
              title="Overall course completion is calculated from required lessons you have marked complete."
            >
              <span className="text-[10px] font-mono uppercase text-[#64748B] block">
                Course Completion
              </span>
              <span className="text-xs font-bold text-[#168C83]">
                {completedRequiredCount} / {totalRequiredCount} Required ({courseProgressPercentage}%)
              </span>
              <span className="hidden sm:block text-[10px] text-[#64748B]">
                Calculated from required lessons completed
              </span>
            </div>
            <div className="w-20 sm:w-28 h-2 rounded-full bg-[#E2E8F0] overflow-hidden">
              <div
                className="h-full bg-[#168C83] rounded-full transition-all duration-300"
                style={{ width: `${courseProgressPercentage}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Main Grid: Player + Workspace (8 cols) & Syllabus Sidebar (4 cols) */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 lg:items-start gap-5 lg:gap-6 max-w-[1440px] mx-auto w-full px-0 sm:px-4 lg:px-6 py-0 sm:py-4 lg:py-6 min-w-0">
        {/* Left Column */}
        <div className="lg:col-span-8 flex flex-col bg-white sm:rounded-xl sm:border border-[#E2E8F0] overflow-hidden min-w-0 shadow-2xs">
          {/* Video Player Container (strictly black inside player) */}
          <div className="relative aspect-video w-full bg-black flex items-center justify-center overflow-hidden">
            {isLessonAccessible && activeLesson?.videoId ? (
              <>
                {isLessonPreview && !isEnrolled && (
                  <div className="absolute top-3 left-3 z-20 flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/95 text-[#168C83] border border-[#168C83]/30 text-[11px] font-extrabold uppercase tracking-wide shadow-sm">
                    <span className="w-2 h-2 rounded-full bg-[#168C83]" />
                    <span>Free Public Preview</span>
                  </div>
                )}

                <div id="ysm-yt-player-container" className="w-full h-full" />

                {videoPlaybackError && (
                  <div className="absolute inset-0 bg-[#102B46]/95 z-30 p-6 flex flex-col items-center justify-center text-center">
                    <p className="text-sm font-bold text-white mb-1">Video Playback Notice</p>
                    <p className="text-xs text-slate-300 max-w-md mb-4">{videoPlaybackError}</p>
                    <div className="flex items-center gap-3">
                      <a
                        href={activeLesson.videoUrl || `https://www.youtube.com/watch?v=${activeLesson.videoId}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-[#168C83] text-white hover:bg-[#13746D] transition-colors"
                      >
                        <span>Open Video in YouTube</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => setVideoPlaybackError(null)}
                        className="px-3.5 py-2 rounded-xl text-xs font-semibold text-white/80 hover:text-white bg-white/10 cursor-pointer"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="w-full h-full p-6 sm:p-8 flex flex-col items-center justify-center text-center bg-[#102B46]">
                <span className="font-mono text-xs uppercase font-bold tracking-wider text-amber-300 mb-1">
                  ENROLLMENT REQUIRED
                </span>
                <h3 className="text-lg font-bold text-white mb-2">
                  {activeLesson?.title || 'Protected Course Lesson'}
                </h3>
                <p className="text-xs text-slate-300 max-w-md mb-6 leading-relaxed">
                  Enroll in <strong>{course.title}</strong> to unlock this lecture, track verified completion, and qualify for certification.
                </p>
                <Link
                  href={`/courses/${course.slug}`}
                  className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-xs font-bold bg-[#168C83] text-white hover:bg-[#13746D] transition-colors"
                >
                  <span>Enroll Now &bull; ₹{course.discountPrice.toLocaleString('en-IN')}</span>
                </Link>
              </div>
            )}
          </div>

          {/* Lesson Controls & Telemetry Strip */}
          <div className="px-4 sm:px-6 py-3.5 bg-white border-b border-[#E2E8F0] space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleToggleComplete}
                  disabled={markingComplete || !isLessonAccessible || !canMarkComplete}
                  aria-disabled={markingComplete || !isLessonAccessible || !canMarkComplete}
                  title={
                    isLessonCompleted
                      ? 'This lesson is completed'
                      : canMarkComplete
                      ? 'Save lesson completion to your course progress'
                      : 'Complete at least 80% verified watch time to unlock Mark as Complete'
                  }
                  className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                    isLessonCompleted
                      ? 'bg-emerald-600 text-white border border-emerald-700 hover:bg-emerald-700 shadow-xs cursor-pointer'
                      : canMarkComplete
                      ? 'bg-[#168C83] text-white hover:bg-[#13746D] shadow-xs cursor-pointer'
                      : 'bg-[#F1F5F9] text-[#64748B] border border-[#E2E8F0] cursor-not-allowed'
                  }`}
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                  <span>
                    {markingComplete
                      ? 'Saving...'
                      : isLessonCompleted
                      ? 'Completed'
                      : 'Mark as Complete'}
                  </span>
                </button>
                {!isLessonCompleted && isRequiredLesson && isLessonAccessible && (
                  <span className="text-[11px] font-medium text-[#64748B]">
                    {canMarkComplete
                      ? '80% watch threshold reached — click Mark as Complete to save.'
                      : `Unlocks at 80% verified watch (${formatReadableDuration(remainingWatchSeconds)} remaining)`}
                  </span>
                )}

                {activeLesson && (
                  <button
                    type="button"
                    onClick={() => toggleBookmark(activeLesson.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                      isBookmarked
                        ? 'bg-[#EFF6FF] text-[#1769AA] border-[#1769AA]/30'
                        : 'bg-white text-[#64748B] border-[#E2E8F0] hover:bg-[#F1F5F9] hover:text-[#102B46]'
                    }`}
                    title={isBookmarked ? 'Remove bookmark' : 'Bookmark this lesson'}
                  >
                    <svg
                      className="w-3.5 h-3.5"
                      viewBox="0 0 24 24"
                      fill={isBookmarked ? 'currentColor' : 'none'}
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z" />
                    </svg>
                    <span>{isBookmarked ? 'Bookmarked' : 'Bookmark'}</span>
                  </button>
                )}

                {isLessonAccessible && activeLesson?.videoId && (
                  <div className="flex items-center gap-1 bg-[#F7F8FA] border border-[#E2E8F0] rounded-xl p-0.5">
                    <span className="text-[10.5px] font-mono text-[#64748B] px-2 hidden sm:inline">
                      Speed
                    </span>
                    {PLAYBACK_RATES.map((rate) => (
                      <button
                        key={rate}
                        type="button"
                        onClick={() => handlePlaybackRateChange(rate)}
                        className={`px-2 py-1 rounded-lg text-[11px] font-mono font-semibold transition-colors cursor-pointer ${
                          playbackRate === rate
                            ? 'bg-[#102B46] text-white'
                            : 'text-[#64748B] hover:text-[#102B46] hover:bg-[#F1F5F9]'
                        }`}
                      >
                        {rate}x
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!prevLesson}
                  onClick={() => prevLesson && changeActiveLesson(prevLesson.id)}
                  title={
                    prevLesson
                      ? `Go to previous lesson: ${prevLesson.title}`
                      : 'You are on the first lesson of this course'
                  }
                  aria-label={
                    prevLesson
                      ? `Previous lesson: ${prevLesson.title}`
                      : 'Previous lesson unavailable (first lesson)'
                  }
                  className="px-3 py-2 rounded-xl text-xs font-semibold text-[#102B46] bg-white border border-[#E2E8F0] hover:bg-[#F1F5F9] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  &larr; Previous
                </button>
                <button
                  type="button"
                  disabled={!nextLesson}
                  onClick={() => nextLesson && changeActiveLesson(nextLesson.id)}
                  title={
                    nextLesson
                      ? `Go to next lesson: ${nextLesson.title}`
                      : 'You are on the final lesson of this course'
                  }
                  aria-label={
                    nextLesson
                      ? `Next lesson: ${nextLesson.title}`
                      : 'Next lesson unavailable (final lesson)'
                  }
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold text-white bg-[#102B46] hover:bg-[#1769AA] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  Next &rarr;
                </button>
                {!nextLesson && orderedLessons.length > 0 && (
                  <span className="text-[11px] font-mono text-[#64748B] bg-[#F1F5F9] px-2.5 py-1.5 rounded-lg border border-[#E2E8F0]">
                    Final lesson
                  </span>
                )}
              </div>
            </div>

            {/* Distinct Playback Position vs Verified Watch Time Telemetry + Compact Contextual Warning */}
            {isLessonAccessible && (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-[11px] text-[#64748B]">
                <div className="flex flex-wrap items-center gap-4 font-mono">
                  <span>
                    Position:{' '}
                    <strong className="text-[#172B3A]">
                      {formatSeconds(currentPlaybackPosition)} / {formatSeconds(authoritativeDuration)}
                    </strong>
                  </span>
                  <span className="flex items-center gap-2">
                    <span>
                      Verified Watch:{' '}
                      <strong className={verifiedWatchPercent >= 80 ? 'text-emerald-700' : 'text-[#102B46]'}>
                        {formatSeconds(verifiedWatchSeconds)} / {formatSeconds(authoritativeDuration)} ({verifiedWatchPercent}%)
                      </strong>
                    </span>
                    <span className="w-20 h-1.5 rounded-full bg-[#E2E8F0] overflow-hidden inline-block">
                      <span
                        className={`block h-full transition-all duration-300 ${
                          verifiedWatchPercent >= 80 ? 'bg-emerald-600' : 'bg-[#168C83]'
                        }`}
                        style={{ width: `${verifiedWatchPercent}%` }}
                      />
                    </span>
                  </span>
                </div>

                {completionNotice && (
                  <div
                    role="status"
                    className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-medium"
                  >
                    <span>{completionNotice}</span>
                    <button
                      type="button"
                      onClick={() => setCompletionNotice(null)}
                      className="text-emerald-700 hover:text-emerald-900 font-bold cursor-pointer"
                      aria-label="Dismiss confirmation"
                    >
                      ✕
                    </button>
                  </div>
                )}

                {completionError && (
                  <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[11px]">
                    <span>{completionError}</span>
                    <button
                      type="button"
                      onClick={() => setCompletionError(null)}
                      className="text-amber-700 hover:text-amber-900 font-bold cursor-pointer"
                      aria-label="Dismiss warning"
                    >
                      ✕
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 5-Tab Lesson Workspace */}
          <div className="flex border-b border-[#E2E8F0] px-4 sm:px-6 bg-white overflow-x-auto">
            {(
              [
                { id: 'overview', label: 'Overview' },
                { id: 'notes', label: 'Personal Notes' },
                { id: 'resources', label: 'Resources' },
                {
                  id: 'assignments',
                  label: currentQuiz ? 'Assessments & Quiz' : 'Assignments',
                },
                { id: 'qa', label: 'Q&A' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`py-3.5 px-4 text-xs font-bold border-b-2 whitespace-nowrap transition-colors cursor-pointer ${
                  activeTab === tab.id
                    ? 'border-[#168C83] text-[#102B46]'
                    : 'border-transparent text-[#64748B] hover:text-[#102B46]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Workspace Content */}
          <div className="p-5 sm:p-6 text-left flex-1 bg-white">
            {activeTab === 'overview' && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[11px] text-[#168C83] font-bold uppercase">
                    {activeSection?.title}
                  </span>
                  <span className="text-[10.5px] font-mono px-2 py-0.5 rounded bg-[#F1F5F9] text-[#102B46] font-semibold">
                    {getLessonTypeLabel(activeLesson?.lessonType)} &bull;{' '}
                    {formatSeconds(authoritativeDuration)}
                  </span>
                  {isLessonPreview && (
                    <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-[#E6F4F3] text-[#168C83] border border-[#168C83]/25 uppercase">
                      Free Preview
                    </span>
                  )}
                </div>

                <h2 className="text-xl font-bold text-[#102B46] leading-snug">
                  {activeLesson?.title}
                </h2>

                {activeLesson?.contentText || activeLesson?.description ? (
                  <div className="prose prose-sm text-[#172B3A] max-w-none whitespace-pre-wrap leading-relaxed">
                    {activeLesson.contentText || activeLesson.description}
                  </div>
                ) : (
                  <p className="text-xs text-[#64748B] leading-relaxed">
                    Follow along with the video lecture above. Complete at least 80% of the verified lesson duration to mark this lesson complete.
                  </p>
                )}

                <div className="pt-4 border-t border-[#E2E8F0] grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="p-3.5 rounded-xl bg-[#F7F8FA] border border-[#E2E8F0]">
                    <span className="text-[10.5px] font-mono uppercase text-[#64748B] block mb-1">
                      Instructor
                    </span>
                    <span className="text-xs font-bold text-[#102B46] block">
                      {course.instructorName}
                    </span>
                    <span className="text-[11px] text-[#64748B]">{course.instructorTitle}</span>
                  </div>

                  <div className="p-3.5 rounded-xl bg-[#F7F8FA] border border-[#E2E8F0]">
                    <span className="text-[10.5px] font-mono uppercase text-[#64748B] block mb-1">
                      Completion Rule
                    </span>
                    <span className="text-xs font-bold text-[#102B46] block">
                      {isRequiredLesson ? 'Required for Course Completion' : 'Optional Supplemental Lesson'}
                    </span>
                    <span className="text-[11px] text-[#64748B]">
                      Minimum 80% server-verified watch time ({Math.ceil(authoritativeDuration * 0.8)}s)
                    </span>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'notes' && (
              <div className="max-w-3xl space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-[#102B46]">Personal Lesson Notes</h3>
                    <p className="text-[11px] text-[#64748B]">
                      Synced to your student account across devices for {activeLesson?.title}.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {noteSaving ? (
                      <span className="text-[11px] font-mono text-[#64748B]">Saving...</span>
                    ) : noteSavedAt ? (
                      <span className="text-[11px] font-mono text-[#168C83] bg-[#E6F4F3] px-2.5 py-1 rounded-lg">
                        Saved v{noteVersion} &bull; {noteSavedAt}
                      </span>
                    ) : null}
                    {noteRevisions.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowNoteHistory((prev) => !prev)}
                        className="text-[11px] font-semibold text-[#102B46] px-2.5 py-1 rounded-lg border border-[#E2E8F0] hover:bg-[#F1F5F9] cursor-pointer"
                      >
                        {showNoteHistory ? 'Hide History' : `History (${noteRevisions.length})`}
                      </button>
                    )}
                  </div>
                </div>

                {noteConflict && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Note was updated in another session (v{noteConflict.latestVersion}). Reload latest before saving.
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setPersonalNote(noteConflict.latestContent);
                        setNoteVersion(noteConflict.latestVersion);
                        setNoteConflict(null);
                      }}
                      className="px-3 py-1 rounded-lg bg-amber-700 text-white font-bold text-[11px] cursor-pointer"
                    >
                      Load Latest (v{noteConflict.latestVersion})
                    </button>
                  </div>
                )}

                <textarea
                  rows={8}
                  value={personalNote}
                  onChange={(e) => handleSavePersonalNote(e.target.value)}
                  placeholder="Write your key takeaways, commands, or questions for this lesson..."
                  className="w-full rounded-xl border border-[#E2E8F0] bg-[#F7F8FA] p-3.5 text-xs text-[#172B3A] leading-relaxed focus:bg-white focus:border-[#168C83] focus:outline-hidden"
                />

                {showNoteHistory && noteRevisions.length > 0 && (
                  <div className="p-3.5 rounded-xl bg-[#F7F8FA] border border-[#E2E8F0] space-y-2">
                    <span className="text-[11px] font-mono font-bold uppercase text-[#102B46] block">
                      Recent Revisions (up to 20)
                    </span>
                    <div className="max-h-48 overflow-y-auto divide-y divide-[#E2E8F0]">
                      {noteRevisions.map((rev) => (
                        <div key={rev.id} className="py-2 flex items-start justify-between gap-3 text-xs">
                          <div className="min-w-0">
                            <span className="font-mono text-[10.5px] text-[#168C83] font-bold">
                              v{rev.version} &bull; {new Date(rev.createdAt).toLocaleString()}
                            </span>
                            <p className="text-[#64748B] truncate max-w-md">{rev.content || '(empty)'}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleSavePersonalNote(rev.content)}
                            className="text-[11px] font-semibold text-[#1769AA] hover:underline shrink-0 cursor-pointer"
                          >
                            Restore
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'resources' && (
              <div className="max-w-3xl space-y-3">
                <h3 className="text-base font-bold text-[#102B46]">Lesson Resources</h3>
                {lessonResources.length > 0 ? (
                  <div className="space-y-2.5">
                    {lessonResources.map((res) => (
                      <div
                        key={res.id}
                        className="p-3.5 rounded-xl bg-[#F7F8FA] border border-[#E2E8F0] flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <span className="text-xs font-bold text-[#102B46] block truncate">
                            {res.title}
                          </span>
                          <span className="text-[11px] font-mono text-[#64748B] uppercase">
                            {res.fileType}
                            {res.fileSizeMb ? ` • ${res.fileSizeMb} MB` : ''}
                          </span>
                        </div>
                        <a
                          href={res.fileUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-1.5 rounded-lg text-xs font-bold text-[#102B46] bg-white hover:bg-[#F1F5F9] border border-[#E2E8F0] shrink-0"
                        >
                          Download
                        </a>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="p-5 rounded-xl bg-[#F7F8FA] border border-[#E2E8F0] text-xs text-[#64748B]">
                    No downloadable files are attached to this lesson yet.
                  </div>
                )}
              </div>
            )}

            {activeTab === 'assignments' && (
              <div className="max-w-2xl space-y-6">
                {currentQuiz ? (
                  <div className="space-y-4">
                    <div>
                      <h3 className="text-lg font-bold text-[#102B46] mb-1">{currentQuiz.title}</h3>
                      <p className="text-xs text-[#64748B]">
                        Passing threshold: {currentQuiz.passPercentage}% &bull;{' '}
                        {currentQuiz.questions.length} Questions
                      </p>
                    </div>

                    {quizResult && (
                      <div
                        className={`p-4 rounded-xl border text-xs ${
                          quizResult.passed
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                            : 'bg-red-50 border-red-200 text-red-800'
                        }`}
                      >
                        <span className="font-bold block text-sm mb-1">
                          {quizResult.passed ? 'Quiz Passed' : 'Quiz Not Passed'}
                        </span>
                        <span>
                          Score: {quizResult.score} / {quizResult.total} ({quizResult.percentage}%).
                        </span>
                      </div>
                    )}

                    <form onSubmit={handleQuizSubmit} className="space-y-4">
                      {currentQuiz.questions.map((q, qIdx) => (
                        <div
                          key={q.id}
                          className="p-4 rounded-xl bg-[#F7F8FA] border border-[#E2E8F0] space-y-3"
                        >
                          <span className="text-xs font-mono text-[#168C83] font-bold block">
                            Question {qIdx + 1} of {currentQuiz.questions.length} ({q.points} pts)
                          </span>
                          <p className="text-sm font-semibold text-[#172B3A]">{q.prompt}</p>
                          <div className="space-y-2">
                            {q.options.map((opt, optIdx) => {
                              const isSelected = (quizAnswers[q.id] || []).includes(optIdx);
                              const isMulti = q.type === 'multiple';
                              return (
                                <button
                                  key={optIdx}
                                  type="button"
                                  onClick={() => handleSelectQuizOption(q.id, optIdx, isMulti)}
                                  className={`w-full text-left p-3 rounded-lg text-xs font-medium border transition-colors flex items-center justify-between cursor-pointer ${
                                    isSelected
                                      ? 'bg-[#E6F4F3] border-[#168C83] text-[#102B46]'
                                      : 'bg-white border-[#E2E8F0] text-[#172B3A] hover:bg-[#F1F5F9]'
                                  }`}
                                >
                                  <span>{opt}</span>
                                  <span
                                    className={`w-4 h-4 rounded-${isMulti ? 'md' : 'full'} border flex items-center justify-center ${
                                      isSelected
                                        ? 'bg-[#168C83] border-[#168C83]'
                                        : 'border-[#CBD5E1]'
                                    }`}
                                  >
                                    {isSelected && <span className="w-1.5 h-1.5 bg-white rounded-full" />}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}

                      <button
                        type="submit"
                        disabled={submittingQuiz}
                        className="py-2.5 px-5 rounded-xl font-bold text-xs bg-[#102B46] text-white hover:bg-[#1769AA] transition-colors cursor-pointer disabled:opacity-60"
                      >
                        {submittingQuiz ? 'Evaluating...' : 'Submit Assessment'}
                      </button>
                    </form>
                  </div>
                ) : currentAssignment ? (
                  <form onSubmit={handleAssignmentSubmit} className="space-y-4">
                    <h3 className="text-lg font-bold text-[#102B46]">{currentAssignment.title}</h3>
                    <p className="text-xs text-[#172B3A] leading-relaxed whitespace-pre-wrap">
                      {currentAssignment.instructions}
                    </p>
                    <div className="p-4 rounded-xl bg-[#F7F8FA] border border-[#E2E8F0] space-y-3">
                      <label className="text-xs font-mono uppercase text-[#168C83] font-bold block">
                        Your Practical Solution / Repository URL
                      </label>
                      <textarea
                        rows={4}
                        value={assignmentText}
                        onChange={(e) => setAssignmentText(e.target.value)}
                        placeholder="Paste your repository URL or solution notes..."
                        className="w-full bg-white text-[#172B3A] text-xs p-3 rounded-lg border border-[#E2E8F0] focus:outline-hidden focus:border-[#168C83]"
                      />
                      {assignmentStatus && (
                        <p className="text-xs text-[#168C83] font-semibold">{assignmentStatus}</p>
                      )}
                      <button
                        type="submit"
                        disabled={submittingAssignment || !assignmentText.trim()}
                        className="py-2.5 px-4 rounded-xl text-xs font-bold bg-[#102B46] text-white hover:bg-[#1769AA] cursor-pointer disabled:opacity-50"
                      >
                        {submittingAssignment ? 'Submitting...' : 'Submit Assignment'}
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="p-5 rounded-xl bg-[#F7F8FA] border border-[#E2E8F0] text-xs text-[#64748B]">
                    No graded quiz or assignment is attached to this lesson.
                  </div>
                )}
              </div>
            )}

            {activeTab === 'qa' && (
              <div className="space-y-4">
                <div>
                  <h3 className="text-base font-bold text-[#102B46]">Lesson Q&amp;A &amp; Issue Report</h3>
                  <p className="text-xs text-[#64748B] mt-1">
                    Need help with this lecture or spotted a playback/content issue? Send a note to the YSM Infotech academic support team.
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-[#F7F8FA] border border-[#E2E8F0] space-y-3">
                  <textarea
                    rows={3}
                    value={issueSummary}
                    onChange={(e) => setIssueSummary(e.target.value)}
                    placeholder={`Describe your question or issue for "${activeLesson?.title || 'this lesson'}"...`}
                    className="w-full bg-white text-[#172B3A] text-xs p-3 rounded-lg border border-[#E2E8F0] focus:outline-hidden focus:border-[#168C83]"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-[11px] text-[#64748B]">
                      Course: {course.title} &bull; Lesson: {activeLesson?.title}
                    </span>
                    <Link
                      href={`/contact?subject=${encodeURIComponent(
                        `Lesson Support: ${course.title} - ${activeLesson?.title || ''}`
                      )}&message=${encodeURIComponent(issueSummary)}`}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-[#102B46] text-white hover:bg-[#1769AA] transition-colors"
                    >
                      Continue to Support Form &rarr;
                    </Link>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Column (4 cols): Collapsible Course Syllabus */}
        <aside className="lg:col-span-4 bg-white flex flex-col border-y sm:border border-[#E2E8F0] sm:rounded-xl overflow-hidden min-w-0 h-fit lg:max-h-[calc(100vh-120px)] lg:sticky lg:top-4 shadow-2xs">
          <div className="p-4 border-b border-[#E2E8F0] bg-white space-y-2.5 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="font-mono text-xs uppercase font-bold text-[#102B46] tracking-wider block">
                  Course Syllabus
                </span>
                <span className="text-xs text-[#64748B]">
                  {sections.length} Modules &bull; {lessons.length} Lessons
                </span>
              </div>
              {!isEnrolled && (
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[#E6F4F3] text-[#168C83] border border-[#168C83]/25 uppercase font-bold shrink-0">
                  Preview Mode
                </span>
              )}
            </div>

            {bookmarkedLessonIds.length > 0 && (
              <button
                type="button"
                onClick={() => setShowBookmarksOnly((prev) => !prev)}
                className={`w-full py-1.5 px-3 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer text-left flex items-center justify-between ${
                  showBookmarksOnly
                    ? 'bg-[#EFF6FF] border-[#1769AA]/30 text-[#1769AA]'
                    : 'bg-[#F7F8FA] border-[#E2E8F0] text-[#64748B] hover:text-[#102B46]'
                }`}
              >
                <span>Bookmarked Lessons ({bookmarkedLessonIds.length})</span>
                <span>{showBookmarksOnly ? 'Show All' : 'Filter'}</span>
              </button>
            )}
          </div>

          <div className="divide-y divide-[#E2E8F0] overflow-y-auto flex-1">
            {orderedSections.map((section) => {
              const sectionLessons = orderedLessons.filter((l) => l.sectionId === section.id);
              const visibleLessons = showBookmarksOnly
                ? sectionLessons.filter((l) => bookmarkedLessonIds.includes(l.id))
                : sectionLessons;
              if (showBookmarksOnly && visibleLessons.length === 0) return null;

              const sectionDoneCount = sectionLessons.filter((l) =>
                completedLessonIds.includes(l.id)
              ).length;
              const isCollapsed = Boolean(collapsedSections[section.id]);

              return (
                <div key={section.id} className="text-left">
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsedSections((prev) => ({
                        ...prev,
                        [section.id]: !prev[section.id],
                      }))
                    }
                    className="w-full p-3.5 bg-[#F7F8FA] hover:bg-[#F1F5F9] text-xs font-bold text-[#102B46] flex items-center justify-between gap-2 border-b border-[#E2E8F0] transition-colors cursor-pointer text-left"
                  >
                    <div className="min-w-0 flex-1">
                      <span className="block break-words leading-snug">{section.title}</span>
                      <span className="text-[10.5px] font-mono font-normal text-[#64748B] block mt-0.5">
                        {sectionDoneCount}/{sectionLessons.length} completed
                      </span>
                    </div>
                    <svg
                      className={`w-4 h-4 text-[#64748B] shrink-0 transition-transform ${
                        isCollapsed ? '-rotate-90' : ''
                      }`}
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                    >
                      <polyline points="6 9 12 15 18 9" />
                    </svg>
                  </button>

                  {!isCollapsed && (
                    <div className="divide-y divide-[#F1F5F9]">
                      {visibleLessons.map((les) => {
                        const isCurrent = les.id === activeLesson?.id;
                        const isDone = completedLessonIds.includes(les.id);
                        const isPreview = Boolean(les.isFreePreview || les.isPreview);
                        const isLocked = !isEnrolled && !isPreview;
                        const lesBookmarked = bookmarkedLessonIds.includes(les.id);

                        return (
                          <button
                            key={les.id}
                            type="button"
                            onClick={() => changeActiveLesson(les.id)}
                            className={`w-full p-3.5 text-left transition-colors flex items-start gap-3 cursor-pointer ${
                              isCurrent
                                ? 'bg-[#E6F4F3]/75 border-l-4 border-[#168C83]'
                                : 'hover:bg-[#F1F5F9]'
                            }`}
                          >
                            {/* Status Indicator: Completed / Current / Locked / Available */}
                            <div className="mt-0.5 shrink-0">
                              {isDone ? (
                                <span
                                  className="w-4 h-4 rounded-full bg-emerald-600 text-white flex items-center justify-center text-[10px] font-bold"
                                  title="Completed"
                                >
                                  ✓
                                </span>
                              ) : isLocked ? (
                                <span
                                  className="w-4 h-4 text-[#64748B] flex items-center justify-center text-[11px]"
                                  title="Locked - Enrollment Required"
                                >
                                  🔒
                                </span>
                              ) : isCurrent ? (
                                <span
                                  className="w-4 h-4 rounded-full bg-[#168C83] text-white flex items-center justify-center text-[9px] font-bold"
                                  title="Current Lesson"
                                >
                                  ▶
                                </span>
                              ) : (
                                <span
                                  className="w-4 h-4 rounded-full border border-[#CBD5E1] block"
                                  title="Available"
                                />
                              )}
                            </div>

                            <div className="flex-1 min-w-0">
                              <div className="flex items-start justify-between gap-2">
                                <span
                                  className={`text-xs break-words leading-snug ${
                                    isCurrent ? 'font-bold text-[#102B46]' : 'font-medium text-[#172B3A]'
                                  }`}
                                >
                                  {les.title}
                                </span>
                                {lesBookmarked && (
                                  <span
                                    className="text-[#1769AA] text-[11px] shrink-0"
                                    title="Bookmarked"
                                  >
                                    ★
                                  </span>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                <span className="text-[10.5px] text-[#64748B] font-mono">
                                  {formatSeconds(les.durationSeconds)} &bull;{' '}
                                  {getLessonTypeLabel(les.lessonType)}
                                </span>
                                {isPreview && (
                                  <span className="text-[9.5px] font-mono px-1.5 py-0.5 rounded bg-[#E6F4F3] text-[#168C83] border border-[#168C83]/20 font-bold">
                                    FREE PREVIEW
                                  </span>
                                )}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </aside>
      </div>
    </div>
  );
}
