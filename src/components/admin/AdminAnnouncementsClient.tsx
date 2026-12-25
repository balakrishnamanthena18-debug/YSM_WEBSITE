'use client';

import React, { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useDialog } from '@/components/ui/AppDialogProvider';
import {
  createAnnouncementAction,
  sendAnnouncementEmailAction,
  updateAnnouncementStatusAction,
} from '@/app/actions/admin';
import type { AdminAnnouncementRecord } from '@/lib/admin/admin-queries';

interface CourseOption {
  id: string;
  title: string;
}

interface AdminAnnouncementsClientProps {
  migrationPending: boolean;
  announcements: AdminAnnouncementRecord[];
  courses: CourseOption[];
}

export function AdminAnnouncementsClient({
  migrationPending,
  announcements,
  courses,
}: AdminAnnouncementsClientProps) {
  const router = useRouter();
  const dialog = useDialog();
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [targetAudience, setTargetAudience] =
    useState<AdminAnnouncementRecord['targetAudience']>('all_students');
  const [courseId, setCourseId] = useState(courses[0]?.id || '');
  const [scheduledFor, setScheduledFor] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleSubmit = (status: 'draft' | 'scheduled' | 'published') => {
    setFeedback(null);
    startTransition(async () => {
      const res = await createAnnouncementAction({
        title,
        message,
        targetAudience,
        courseId: targetAudience === 'specific_course' ? courseId : undefined,
        status,
        scheduledFor: status === 'scheduled' ? scheduledFor : undefined,
      });
      if (res.success) {
        setTitle('');
        setMessage('');
        setScheduledFor('');
        setFeedback({ type: 'ok', text: `Announcement saved as ${status}.` });
        router.refresh();
      } else {
        setFeedback({ type: 'err', text: res.error || 'Failed to save announcement.' });
      }
    });
  };

  const handleStatusChange = (
    id: string,
    status: AdminAnnouncementRecord['status']
  ) => {
    startTransition(async () => {
      setFeedback(null);
      const res = await updateAnnouncementStatusAction(id, status);
      if (res.success) {
        setFeedback({ type: 'ok', text: `Announcement marked as ${status}.` });
        router.refresh();
      } else {
        setFeedback({ type: 'err', text: res.error || 'Status update failed.' });
      }
    });
  };

  const handleSendEmail = async (ann: AdminAnnouncementRecord) => {
    const confirmed = await dialog.confirm({
      title: 'Send Announcement Email',
      message: `Send email notification for "${ann.title}" via Gmail SMTP to the selected audience?`,
      confirmLabel: 'Send Emails',
      cancelLabel: 'Cancel',
      tone: 'warning',
    });
    if (!confirmed) return;
    startTransition(async () => {
      setFeedback(null);
      const res = await sendAnnouncementEmailAction(ann.id);
      if (res.success) {
        setFeedback({
          type: 'ok',
          text: `Email distribution accepted by SMTP for ${res.sentCount} recipient(s).`,
        });
        router.refresh();
      } else {
        setFeedback({ type: 'err', text: res.error || 'Email distribution failed.' });
      }
    });
  };

  return (
    <div className="space-y-6">
      {migrationPending && (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 text-xs text-amber-900 space-y-1">
          <div className="font-bold">Announcements Table Migration Pending Approval</div>
          <p>
            To persist announcements, drafts, schedules, and email timestamps in PostgreSQL, apply{' '}
            <code className="font-mono font-semibold">
              supabase/migrations/20261224000000_admin_certificates_and_announcements.sql
            </code>{' '}
            after owner approval.
          </p>
        </div>
      )}

      {feedback && (
        <div
          className={`p-3.5 rounded-xl text-xs border ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-rose-50 text-rose-800 border-rose-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Composer */}
      <div className="rounded-2xl bg-white border border-[#E3ECEA] p-6 shadow-2xs space-y-4">
        <div className="flex items-center justify-between border-b border-[#E3ECEA] pb-3">
          <h2 className="text-sm font-bold text-[#111817]">Create Announcement</h2>
          <span className="font-mono text-[11px] text-[#586765]">
            Explicit Admin Action Required for Email
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div>
            <label className="block font-semibold text-[#111817] mb-1">Title *</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Weekend Live Cloud Lab Schedule"
              className="w-full h-10 px-3 rounded-lg border border-[#E3ECEA]"
            />
          </div>

          <div>
            <label className="block font-semibold text-[#111817] mb-1">Target Audience *</label>
            <select
              value={targetAudience}
              onChange={(e) =>
                setTargetAudience(e.target.value as AdminAnnouncementRecord['targetAudience'])
              }
              className="w-full h-10 px-3 rounded-lg border border-[#E3ECEA] bg-white"
            >
              <option value="all_students">All Students</option>
              <option value="specific_course">Specific Course</option>
              <option value="instructors">Instructors</option>
              <option value="administrators">Administrators</option>
            </select>
          </div>

          {targetAudience === 'specific_course' && (
            <div>
              <label className="block font-semibold text-[#111817] mb-1">Select Course *</label>
              <select
                value={courseId}
                onChange={(e) => setCourseId(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-[#E3ECEA] bg-white"
              >
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block font-semibold text-[#111817] mb-1">
              Schedule Publication (Optional)
            </label>
            <input
              type="datetime-local"
              value={scheduledFor}
              onChange={(e) => setScheduledFor(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-[#E3ECEA]"
            />
          </div>
        </div>

        <div className="text-xs">
          <label className="block font-semibold text-[#111817] mb-1">Message *</label>
          <textarea
            rows={4}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Write the official announcement message..."
            className="w-full p-3 rounded-lg border border-[#E3ECEA]"
          />
        </div>

        <div className="flex flex-wrap gap-2.5 pt-2">
          <button
            type="button"
            disabled={isPending || migrationPending}
            onClick={() => handleSubmit('published')}
            className="px-4 py-2 rounded-lg bg-[#176B68] hover:bg-[#104E4D] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            Publish Announcement
          </button>
          <button
            type="button"
            disabled={isPending || migrationPending}
            onClick={() => handleSubmit('draft')}
            className="px-4 py-2 rounded-lg border border-[#E3ECEA] text-[#111817] text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            Save as Draft
          </button>
          {scheduledFor && (
            <button
              type="button"
              disabled={isPending || migrationPending}
              onClick={() => handleSubmit('scheduled')}
              className="px-4 py-2 rounded-lg border border-[#176B68] text-[#176B68] text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              Schedule
            </button>
          )}
        </div>
      </div>

      {/* History Table */}
      <div className="rounded-2xl bg-white border border-[#E3ECEA] shadow-2xs overflow-x-auto">
        <div className="px-5 py-3.5 border-b border-[#E3ECEA] bg-[#F8FAFA]">
          <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-[#111817]">
            Announcement History ({announcements.length})
          </h2>
        </div>
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[#E3ECEA] text-[#586765] font-mono text-[10px] uppercase">
              <th className="py-3 px-4">Title &amp; Message</th>
              <th className="py-3 px-4">Audience</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4">Timestamp</th>
              <th className="py-3 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E3ECEA]">
            {announcements.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-8 text-center text-[#586765]">
                  No announcements recorded yet.
                </td>
              </tr>
            ) : (
              announcements.map((a) => (
                <tr key={a.id}>
                  <td className="py-3 px-4 max-w-md">
                    <div className="font-semibold text-[#111817]">{a.title}</div>
                    <div className="text-[#586765] line-clamp-2">{a.message}</div>
                  </td>
                  <td className="py-3 px-4 font-mono text-[11px] text-[#586765]">
                    {a.courseTitle || a.targetAudience}
                  </td>
                  <td className="py-3 px-4">
                    <span className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-[#F8FAFA] border border-[#E3ECEA] text-[#111817]">
                      {a.status}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-[#586765]">
                    {new Date(a.publishedAt || a.createdAt).toLocaleDateString('en-IN')}
                  </td>
                  <td className="py-3 px-4 text-right space-x-2">
                    {a.status === 'draft' && (
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => handleStatusChange(a.id, 'published')}
                        className="px-2.5 py-1 rounded-lg bg-[#176B68] text-white font-semibold cursor-pointer"
                      >
                        Publish
                      </button>
                    )}
                    {a.status === 'published' && (
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => handleSendEmail(a)}
                        className="px-2.5 py-1 rounded-lg border border-[#176B68] text-[#176B68] font-semibold cursor-pointer"
                      >
                        {a.emailSentAt ? 'Resend Email' : 'Send Email'}
                      </button>
                    )}
                    {a.status !== 'archived' && (
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => handleStatusChange(a.id, 'archived')}
                        className="px-2.5 py-1 rounded-lg border border-[#E3ECEA] text-[#586765] font-semibold cursor-pointer"
                      >
                        Archive
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
