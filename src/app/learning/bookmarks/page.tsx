import React from 'react';
import Link from 'next/link';
import { requireAuth } from '@/lib/auth/session';
import { listUserBookmarkedLessons } from '@/lib/db/learning-workspace';
import { Container } from '@/components/ui/Container';

export const dynamic = 'force-dynamic';

export default async function BookmarksPage() {
  const user = await requireAuth();
  const bookmarks = await listUserBookmarkedLessons(user.id);

  return (
    <div className="py-10 bg-[#F7F8FA] min-h-[80vh]">
      <Container className="max-w-5xl">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <span className="text-[11px] font-mono uppercase tracking-wider text-[#094860] font-bold block">
              Student Learning Portal
            </span>
            <h1 className="text-2xl font-bold text-[#082734] mt-0.5">Bookmarked Lessons</h1>
            <p className="text-xs text-[#64748B] mt-1">
              Quickly jump back to saved lectures across your enrolled courses.
            </p>
          </div>
          <Link
            href="/learning/my-courses"
            className="px-4 py-2 rounded-xl text-xs font-semibold text-[#082734] bg-white border border-[#E2E8F0] hover:bg-[#F1F5F9] transition-colors"
          >
            Back to My Courses
          </Link>
        </div>

        {bookmarks.length === 0 ? (
          <div className="p-10 rounded-2xl bg-white border border-[#E2E8F0] text-center">
            <h2 className="text-base font-bold text-[#082734] mb-1">No bookmarked lessons yet</h2>
            <p className="text-xs text-[#64748B] mb-5">
              Use the Bookmark button in any course player to save important lectures for quick review.
            </p>
            <Link
              href="/learning/my-courses"
              className="inline-flex items-center px-5 py-2.5 rounded-xl text-xs font-bold bg-[#094860] text-white hover:bg-[#073649] transition-colors"
            >
              Browse My Courses
            </Link>
          </div>
        ) : (
          <div className="space-y-3">
            {bookmarks.map((b) => (
              <div
                key={b.bookmarkId}
                className="p-4 sm:p-5 rounded-2xl bg-white border border-[#E2E8F0] flex flex-wrap items-center justify-between gap-4 hover:border-[#094860]/40 transition-colors"
              >
                <div className="min-w-0 flex-1">
                  <span className="text-[11px] font-mono uppercase text-[#094860] font-bold block truncate">
                    {b.courseTitle} &bull; {b.sectionTitle}
                  </span>
                  <h2 className="text-sm sm:text-base font-bold text-[#082734] mt-0.5 break-words">
                    {b.lessonTitle}
                  </h2>
                  <span className="text-[11px] font-mono text-[#64748B] block mt-1">
                    {Math.max(1, Math.round(b.durationSeconds / 60))} min &bull; {b.lessonType.toUpperCase()}
                  </span>
                </div>

                <Link
                  href={`/learning/courses/${b.courseId}?lessonId=${encodeURIComponent(b.lessonId)}`}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-[#082734] text-white hover:bg-[#094860] transition-colors shrink-0"
                >
                  Resume Lesson &rarr;
                </Link>
              </div>
            ))}
          </div>
        )}
      </Container>
    </div>
  );
}
