'use client';

import React, { useState, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import {
  manualEnrollStudentAction,
  revokeStudentEnrollmentAction,
} from '@/app/actions/admin';
import type { AdminEnrollmentRow } from '@/lib/admin/admin-queries';

interface CourseOption {
  id: string;
  title: string;
}

interface AdminEnrollmentsClientProps {
  initialEnrollments: AdminEnrollmentRow[];
  courses: CourseOption[];
}

export function AdminEnrollmentsClient({
  initialEnrollments,
  courses,
}: AdminEnrollmentsClientProps) {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'revoked'>('all');
  const [studentEmail, setStudentEmail] = useState('');
  const [selectedCourseId, setSelectedCourseId] = useState(courses[0]?.id || '');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return initialEnrollments.filter((row) => {
      if (statusFilter !== 'all' && row.status !== statusFilter) return false;
      if (!q) return true;
      return (
        row.studentName.toLowerCase().includes(q) ||
        row.studentEmail.toLowerCase().includes(q) ||
        row.courseTitle.toLowerCase().includes(q)
      );
    });
  }, [initialEnrollments, search, statusFilter]);

  const handleGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentEmail.trim() || !selectedCourseId || submitting) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await manualEnrollStudentAction(studentEmail.trim(), selectedCourseId);
      if (res.success) {
        setFeedback({ type: 'ok', text: 'Enrollment granted successfully.' });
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
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-[#111817]">Grant Manual Course Access</h2>
          <span className="font-mono text-[11px] text-[#586765]">PostgreSQL Live Action</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <input
            type="email"
            required
            value={studentEmail}
            onChange={(e) => setStudentEmail(e.target.value)}
            placeholder="Registered student email"
            className="h-10 px-3.5 rounded-lg border border-[#E3ECEA] text-sm text-[#111817] focus:outline-none focus:border-[#176B68]"
          />
          <select
            value={selectedCourseId}
            onChange={(e) => setSelectedCourseId(e.target.value)}
            className="h-10 px-3.5 rounded-lg border border-[#E3ECEA] text-sm text-[#111817] bg-white focus:outline-none focus:border-[#176B68]"
          >
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={submitting || !courses.length}
            className="h-10 px-5 rounded-lg bg-[#176B68] hover:bg-[#104E4D] text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-60"
          >
            {submitting ? 'Granting Access...' : 'Grant Enrollment'}
          </button>
        </div>
        {feedback && (
          <p
            className={`text-xs font-medium ${
              feedback.type === 'ok' ? 'text-emerald-700' : 'text-red-600'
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
          placeholder="Filter by student name, email, or course..."
          className="h-10 px-3.5 rounded-lg border border-[#E3ECEA] bg-white text-sm text-[#111817] sm:w-80 focus:outline-none focus:border-[#176B68]"
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'revoked')}
          className="h-10 px-3.5 rounded-lg border border-[#E3ECEA] bg-white text-sm text-[#111817]"
        >
          <option value="all">All Statuses</option>
          <option value="active">Active Only</option>
          <option value="revoked">Revoked Only</option>
        </select>
      </div>

      {/* Enrollments Table */}
      <div className="rounded-2xl bg-white border border-[#E3ECEA] shadow-2xs overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[#E3ECEA] bg-[#F8FAFA] text-[11px] font-mono uppercase tracking-wider text-[#586765]">
              <th className="py-3 px-4">Student</th>
              <th className="py-3 px-4">Course</th>
              <th className="py-3 px-4">Source</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4">Enrolled</th>
              <th className="py-3 px-4 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E3ECEA] text-sm">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-sm text-[#586765]">
                  No enrollment records match your filter.
                </td>
              </tr>
            ) : (
              filtered.map((row) => (
                <tr key={row.id} className="hover:bg-[#F8FAFA]">
                  <td className="py-3 px-4">
                    <div className="font-semibold text-[#111817]">{row.studentName}</div>
                    <div className="text-xs text-[#586765]">{row.studentEmail}</div>
                  </td>
                  <td className="py-3 px-4 font-medium text-[#111817]">{row.courseTitle}</td>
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
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
