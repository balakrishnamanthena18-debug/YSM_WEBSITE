'use client';

import React, { useState, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import {
  manualEnrollStudentAction,
  revokeStudentEnrollmentAction,
} from '@/app/actions/admin';
import { formatEnrollmentOutcomeMessage } from '@/lib/admin/enrollment-feedback';
import type { AdminEnrollmentRow } from '@/lib/admin/admin-queries';

type AccessTypeOption = 'E_LEARNING' | 'LIVE_TRAINING';

interface CourseOption {
  id: string;
  title: string;
  deliveryType: 'LIVE_INSTRUCTOR_LED' | 'RECORDED_SELF_PACED';
  supportsELearning?: boolean;
  supportsLiveTraining?: boolean;
}

function isCourseEligibleForAccessType(c: CourseOption, type: AccessTypeOption): boolean {
  if (type === 'E_LEARNING') {
    return c.supportsELearning ?? c.deliveryType === 'RECORDED_SELF_PACED';
  }
  return c.supportsLiveTraining ?? c.deliveryType === 'LIVE_INSTRUCTOR_LED';
}

interface BatchOption {
  id: string;
  courseId: string;
  batchCode: string;
  title: string;
  scheduleDescription: string;
  status: string;
}

interface AdminEnrollmentsClientProps {
  initialEnrollments: AdminEnrollmentRow[];
  courses: CourseOption[];
  batches: BatchOption[];
}

export function AdminEnrollmentsClient({
  initialEnrollments,
  courses,
  batches,
}: AdminEnrollmentsClientProps) {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [accessTypeFilter, setAccessTypeFilter] = useState<'all' | AccessTypeOption>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'revoked'>('all');

  const [accessType, setAccessType] = useState<AccessTypeOption>('E_LEARNING');
  const [studentEmail, setStudentEmail] = useState('');

  const eligibleCourses = useMemo(() => {
    return courses.filter((c) => isCourseEligibleForAccessType(c, accessType));
  }, [courses, accessType]);

  const [selectedCourseId, setSelectedCourseId] = useState(
    () => courses.find((c) => isCourseEligibleForAccessType(c, 'E_LEARNING'))?.id || ''
  );

  const effectiveCourseId = useMemo(() => {
    if (eligibleCourses.some((c) => c.id === selectedCourseId)) {
      return selectedCourseId;
    }
    return eligibleCourses[0]?.id || '';
  }, [eligibleCourses, selectedCourseId]);

  const eligibleBatches = useMemo(() => {
    if (accessType !== 'LIVE_TRAINING' || !effectiveCourseId) return [];
    return batches.filter(
      (b) =>
        b.courseId === effectiveCourseId &&
        (b.status === 'upcoming' || b.status === 'ongoing')
    );
  }, [accessType, batches, effectiveCourseId]);

  const [selectedBatchId, setSelectedBatchId] = useState('');
  const effectiveBatchId = useMemo(() => {
    if (eligibleBatches.some((b) => b.id === selectedBatchId)) {
      return selectedBatchId;
    }
    return eligibleBatches[0]?.id || '';
  }, [eligibleBatches, selectedBatchId]);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'warn' | 'err'; text: string } | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return initialEnrollments.filter((row) => {
      if (accessTypeFilter === 'E_LEARNING' && row.deliveryType !== 'RECORDED_SELF_PACED') {
        return false;
      }
      if (accessTypeFilter === 'LIVE_TRAINING' && row.deliveryType !== 'LIVE_INSTRUCTOR_LED') {
        return false;
      }
      if (statusFilter === 'active' && row.status !== 'active') return false;
      if (statusFilter === 'revoked' && row.status === 'active') return false;
      if (!q) return true;
      return (
        row.studentName.toLowerCase().includes(q) ||
        row.studentEmail.toLowerCase().includes(q) ||
        row.courseTitle.toLowerCase().includes(q) ||
        (row.batchTitle && row.batchTitle.toLowerCase().includes(q)) ||
        (row.batchCode && row.batchCode.toLowerCase().includes(q))
      );
    });
  }, [initialEnrollments, search, accessTypeFilter, statusFilter]);

  const handleAccessTypeChange = (nextType: AccessTypeOption) => {
    setAccessType(nextType);
    setFeedback(null);
    const firstCourse = courses.find((c) => isCourseEligibleForAccessType(c, nextType));
    setSelectedCourseId(firstCourse?.id || '');
    setSelectedBatchId('');
  };

  const handleGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentEmail.trim() || !effectiveCourseId || submitting) return;
    if (accessType === 'LIVE_TRAINING' && !effectiveBatchId) {
      setFeedback({
        type: 'err',
        text: 'Please select an active live batch/cohort for Live Training enrollment.',
      });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await manualEnrollStudentAction(
        studentEmail.trim(),
        effectiveCourseId,
        accessType,
        accessType === 'LIVE_TRAINING' ? effectiveBatchId : undefined
      );
      if (res.success) {
        setFeedback({
          type: res.emailStatus === 'enqueue_failed' ? 'warn' : 'ok',
          text: formatEnrollmentOutcomeMessage({ emailStatus: res.emailStatus }),
        });
        setStudentEmail('');
        router.refresh();
      } else {
        setFeedback({ type: 'err', text: res.error || 'Failed to grant enrollment.' });
      }
    } catch {
      setFeedback({ type: 'err', text: 'Unexpected error while granting enrollment.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevoke = async (row: AdminEnrollmentRow) => {
    if (busyId) return;
    setBusyId(row.id);
    setFeedback(null);
    try {
      const res = await revokeStudentEnrollmentAction(row.studentId, row.courseId);
      if (res.success) {
        setFeedback({ type: 'ok', text: `Access revoked for ${row.studentEmail}.` });
        router.refresh();
      } else {
        setFeedback({ type: 'err', text: 'Could not revoke enrollment.' });
      }
    } catch {
      setFeedback({ type: 'err', text: 'Error revoking enrollment.' });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Grant Enrollment Card */}
      <form
        onSubmit={handleGrant}
        className="rounded-2xl bg-white border border-[#E3ECEA] p-5 shadow-2xs space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[#111817]">Grant Manual Course Access</h2>
            <p className="text-xs text-[#586765] mt-0.5">
              Select E-Learning for self-paced courses or Live Training to enroll a student into a specific cohort batch.
            </p>
          </div>
          <span className="font-mono text-[11px] text-[#586765]">PostgreSQL Live Action</span>
        </div>

        {/* Access Type Selector */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleAccessTypeChange('E_LEARNING')}
            className={`px-4 py-2 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
              accessType === 'E_LEARNING'
                ? 'bg-[#176B68] text-white border-[#176B68]'
                : 'bg-[#F8FAFA] text-[#586765] border-[#E3ECEA] hover:border-[#176B68]/40'
            }`}
          >
            E-Learning (Self-Paced)
          </button>
          <button
            type="button"
            onClick={() => handleAccessTypeChange('LIVE_TRAINING')}
            className={`px-4 py-2 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
              accessType === 'LIVE_TRAINING'
                ? 'bg-[#102B46] text-white border-[#102B46]'
                : 'bg-[#F8FAFA] text-[#586765] border-[#E3ECEA] hover:border-[#102B46]/40'
            }`}
          >
            Live Training (Cohort Batch)
          </button>
        </div>

        <div
          className={`grid grid-cols-1 gap-3 ${
            accessType === 'LIVE_TRAINING' ? 'md:grid-cols-4' : 'md:grid-cols-3'
          }`}
        >
          <input
            type="email"
            required
            value={studentEmail}
            onChange={(e) => setStudentEmail(e.target.value)}
            placeholder="Registered student email"
            className="h-10 px-3.5 rounded-lg border border-[#E3ECEA] text-sm text-[#111817] focus:outline-none focus:border-[#176B68]"
          />

          <select
            aria-label="Select course or program"
            required
            value={effectiveCourseId}
            onChange={(e) => {
              setSelectedCourseId(e.target.value);
              setSelectedBatchId('');
            }}
            className="h-10 px-3.5 rounded-lg border border-[#E3ECEA] text-sm text-[#111817] bg-white focus:outline-none focus:border-[#176B68]"
          >
            {eligibleCourses.length === 0 ? (
              <option value="">
                No {accessType === 'E_LEARNING' ? 'E-Learning' : 'Live Training'} courses available
              </option>
            ) : (
              eligibleCourses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))
            )}
          </select>

          {accessType === 'LIVE_TRAINING' && (
            <select
              aria-label="Select live batch"
              required
              value={effectiveBatchId}
              onChange={(e) => setSelectedBatchId(e.target.value)}
              className="h-10 px-3.5 rounded-lg border border-[#E3ECEA] text-sm text-[#111817] bg-white focus:outline-none focus:border-[#102B46]"
            >
              {eligibleBatches.length === 0 ? (
                <option value="">No active cohorts for this course</option>
              ) : (
                eligibleBatches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.batchCode} — {b.title} ({b.status})
                  </option>
                ))
              )}
            </select>
          )}

          <button
            type="submit"
            disabled={
              submitting ||
              !effectiveCourseId ||
              (accessType === 'LIVE_TRAINING' && !effectiveBatchId)
            }
            className="h-10 px-5 rounded-lg bg-[#176B68] hover:bg-[#104E4D] text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
          >
            {submitting
              ? 'Granting Access...'
              : accessType === 'LIVE_TRAINING'
              ? 'Grant Live Batch Access'
              : 'Grant E-Learning Access'}
          </button>
        </div>

        {feedback && (
          <p
            className={`text-xs font-medium ${
              feedback.type === 'ok'
                ? 'text-emerald-700'
                : feedback.type === 'warn'
                ? 'text-amber-700'
                : 'text-red-600'
            }`}
          >
            {feedback.text}
          </p>
        )}
      </form>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3 justify-between">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter by student, course, or batch..."
          className="h-10 px-3.5 rounded-lg border border-[#E3ECEA] bg-white text-sm text-[#111817] sm:w-80 focus:outline-none focus:border-[#176B68]"
        />
        <div className="flex flex-wrap gap-2">
          <select
            aria-label="Filter by access type"
            value={accessTypeFilter}
            onChange={(e) =>
              setAccessTypeFilter(e.target.value as 'all' | AccessTypeOption)
            }
            className="h-10 px-3.5 rounded-lg border border-[#E3ECEA] bg-white text-sm text-[#111817]"
          >
            <option value="all">All Access Types</option>
            <option value="E_LEARNING">E-Learning</option>
            <option value="LIVE_TRAINING">Live Training</option>
          </select>
          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'revoked')}
            className="h-10 px-3.5 rounded-lg border border-[#E3ECEA] bg-white text-sm text-[#111817]"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active Only</option>
            <option value="revoked">Suspended / Revoked</option>
          </select>
        </div>
      </div>

      {/* Enrollments Table */}
      <div className="rounded-2xl bg-white border border-[#E3ECEA] shadow-2xs overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[#E3ECEA] bg-[#F8FAFA] text-[11px] font-mono uppercase tracking-wider text-[#586765]">
              <th className="py-3 px-4">Student</th>
              <th className="py-3 px-4">Course</th>
              <th className="py-3 px-4">Access Type</th>
              <th className="py-3 px-4">Batch / Cohort</th>
              <th className="py-3 px-4">Source</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4">Enrolled</th>
              <th className="py-3 px-4 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E3ECEA] text-sm">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-10 text-center text-sm text-[#586765]">
                  No enrollment records match your filter.
                </td>
              </tr>
            ) : (
              filtered.map((row) => {
                const isLive = row.deliveryType === 'LIVE_INSTRUCTOR_LED';
                return (
                  <tr key={row.id} className="hover:bg-[#F8FAFA]">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#111817]">{row.studentName}</div>
                      <div className="text-xs text-[#586765]">{row.studentEmail}</div>
                    </td>
                    <td className="py-3 px-4 font-medium text-[#111817]">{row.courseTitle}</td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          isLive
                            ? 'bg-blue-50 text-[#1769AA] border border-blue-200'
                            : 'bg-[#EBF7F5] text-[#176B68] border border-[#16B6B8]/30'
                        }`}
                      >
                        {isLive ? 'Live Training' : 'E-Learning'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs text-[#586765]">
                      {isLive ? (
                        row.batchTitle ? (
                          <div>
                            <span className="font-mono font-semibold text-[#111817]">
                              {row.batchCode}
                            </span>
                            <span className="block text-[11px] text-[#586765]">
                              {row.batchTitle}
                            </span>
                          </div>
                        ) : (
                          <span className="text-amber-700 font-medium">Unassigned</span>
                        )
                      ) : (
                        <span>Self-Paced</span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-[#586765] uppercase">
                      {row.source}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          row.status === 'active'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-slate-100 text-slate-600 border border-slate-200'
                        }`}
                      >
                        {row.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs text-[#586765]">
                      {new Date(row.enrolledAt).toLocaleDateString('en-IN')}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {row.status === 'active' ? (
                        <button
                          type="button"
                          disabled={busyId === row.id}
                          onClick={() => handleRevoke(row)}
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-red-200 text-red-700 hover:bg-red-50 cursor-pointer disabled:opacity-50"
                        >
                          {busyId === row.id ? 'Revoking...' : 'Revoke'}
                        </button>
                      ) : (
                        <span className="text-xs text-[#586765]">—</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
