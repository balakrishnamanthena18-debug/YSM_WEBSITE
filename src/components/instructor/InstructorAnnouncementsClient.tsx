'use client';

import React, { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  archiveInstructorAnnouncementAction,
  createInstructorAnnouncementAction,
} from '@/app/actions/instructor';
import { formatIstDateTime, NOT_RECORDED_LABEL } from '@/lib/payments/format-ist';

export interface InstructorAnnouncementRow {
  id: string;
  courseId: string | null;
  courseTitle: string;
  title: string;
  message: string;
  status: string;
  publishedAt: string | null;
  createdAt: string;
}

interface InstructorAnnouncementsClientProps {
  courses: Array<{ id: string; title: string }>;
  announcements: InstructorAnnouncementRow[];
}

export function InstructorAnnouncementsClient({
  courses,
  announcements,
}: InstructorAnnouncementsClientProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [courseId, setCourseId] = useState(courses[0]?.id || '');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [publishNow, setPublishNow] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await createInstructorAnnouncementAction({
        courseId,
        title,
        message,
        publishNow,
      });
      setFeedback({ type: res.success ? 'ok' : 'err', text: res.message });
      if (res.success) {
        setTitle('');
        setMessage('');
        router.refresh();
      }
    });
  };

  const handleArchive = (id: string) => {
    setFeedback(null);
    startTransition(async () => {
      const res = await archiveInstructorAnnouncementAction(id);
      setFeedback({ type: res.success ? 'ok' : 'err', text: res.message });
      if (res.success) router.refresh();
    });
  };

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          role="status"
          className={`rounded-xl px-4 py-2.5 text-xs font-medium border ${
            feedback.type === 'ok'
              ? 'bg-[#E6F4F8] border-[#0EA5B7]/35 text-[#094860]'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Create Form */}
      <form
        onSubmit={handleCreate}
        className="bg-white rounded-2xl border border-[#D7E7ED] p-6 space-y-4 text-xs shadow-2xs"
      >
        <h2 className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#094860]">
          New Course Announcement
        </h2>

        {courses.length === 0 ? (
          <p className="text-[#4C6670]">No assigned courses available for posting announcements.</p>
        ) : (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <label className="block font-semibold text-[#082F3A]">
                Course
                <select
                  value={courseId}
                  onChange={(e) => setCourseId(e.target.value)}
                  className="mt-1 w-full h-10 px-3 rounded-xl border border-[#D7E7ED] bg-white font-normal"
                >
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block font-semibold text-[#082F3A]">
                Announcement Title
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={200}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Week 4 Live Session Schedule Update"
                  className="mt-1 w-full h-10 px-3 rounded-xl border border-[#D7E7ED] font-normal"
                />
              </label>
            </div>

            <label className="block font-semibold text-[#082F3A]">
              Message (plain text)
              <textarea
                rows={3}
                required
                minLength={5}
                maxLength={4000}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Write a clear update for students in this course..."
                className="mt-1 w-full p-3 rounded-xl border border-[#D7E7ED] font-normal"
              />
            </label>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-[#082F3A]">
                <input
                  type="checkbox"
                  checked={publishNow}
                  onChange={(e) => setPublishNow(e.target.checked)}
                />
                Publish immediately
              </label>
              <button
                type="submit"
                disabled={isPending}
                className="h-10 px-5 rounded-xl bg-[#094860] hover:bg-[#073649] text-white font-semibold cursor-pointer disabled:opacity-60"
              >
                {isPending ? 'Saving...' : publishNow ? 'Publish Announcement' : 'Save Draft'}
              </button>
            </div>
          </>
        )}
      </form>

      {/* Previous Announcements */}
      <div className="space-y-3">
        <h2 className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#094860]">
          Announcement History ({announcements.length})
        </h2>
        {announcements.length === 0 ? (
          <div className="bg-white rounded-2xl border border-[#D7E7ED] p-8 text-center text-xs text-[#4C6670]">
            No announcements created yet.
          </div>
        ) : (
          <div className="space-y-3">
            {announcements.map((a) => (
              <article
                key={a.id}
                className="bg-white rounded-2xl border border-[#D7E7ED] p-5 space-y-2 text-xs shadow-2xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <span className="font-mono text-[10.5px] font-bold text-[#094860]">
                      {a.courseTitle}
                    </span>
                    <h3 className="text-sm font-bold text-[#082F3A]">{a.title}</h3>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase bg-[#E6F4F8] text-[#094860] border border-[#0EA5B7]/30">
                      {a.status}
                    </span>
                    {a.status !== 'archived' && (
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => handleArchive(a.id)}
                        className="px-2.5 py-1 rounded-lg border border-[#D7E7ED] hover:bg-[#F2F8FA] font-semibold text-[#4C6670] cursor-pointer"
                      >
                        Archive
                      </button>
                    )}
                  </div>
                </div>
                <p className="text-[#4C6670] whitespace-pre-wrap leading-relaxed">{a.message}</p>
                <div className="font-mono text-[10.5px] text-[#556D76]">
                  Created: {formatIstDateTime(a.createdAt)} &bull; Published:{' '}
                  {a.publishedAt ? formatIstDateTime(a.publishedAt) : NOT_RECORDED_LABEL}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
