'use client';

import React, { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { manualEnrollStudentAction } from '@/app/actions/admin';
import { useDialog } from '@/components/ui/AppDialogProvider';
import {
  bulkEmailStudentsAction,
  bulkEnrollStudentsAction,
  bulkRevokeStudentsAction,
  bulkUpdateStudentAccountStatusAction,
} from '@/app/actions/admin-students';
import type {
  StudentDirectoryRow,
  StudentKpiSummary,
  StudentSegmentFilter,
  StudentSortField,
} from '@/lib/admin/student-queries';

interface StudentDirectoryClientProps {
  kpis: StudentKpiSummary;
  students: StudentDirectoryRow[];
  totalFiltered: number;
  page: number;
  totalPages: number;
  courses: Array<{ id: string; title: string }>;
  initialFilters: {
    search: string;
    status: StudentSegmentFilter;
    courseId: string;
    sort: StudentSortField;
  };
}

function escapeCsvCell(val: string | number | null | undefined): string {
  const s = String(val ?? '');
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function StudentDirectoryClient({
  kpis,
  students,
  totalFiltered,
  page,
  totalPages,
  courses,
  initialFilters,
}: StudentDirectoryClientProps) {
  const router = useRouter();
  const dialog = useDialog();
  const [search, setSearch] = useState(initialFilters.search);
  const [status, setStatus] = useState<StudentSegmentFilter>(initialFilters.status);
  const [courseId, setCourseId] = useState(initialFilters.courseId);
  const [sort, setSort] = useState<StudentSortField>(initialFilters.sort);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkAction, setBulkAction] = useState<
    'enroll' | 'revoke' | 'activate' | 'suspend' | 'email'
  >('enroll');
  const [bulkCourseId, setBulkCourseId] = useState(courses[0]?.id || '');
  const [emailSubject, setEmailSubject] = useState('');
  const [emailMessage, setEmailMessage] = useState('');

  const [grantModalOpen, setGrantModalOpen] = useState(false);
  const [grantEmail, setGrantEmail] = useState('');
  const [grantCourseId, setGrantCourseId] = useState(courses[0]?.id || '');

  const [feedback, setFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
    failures?: Array<{ studentId: string; reason: string }>;
  } | null>(null);
  const [isPending, startTransition] = useTransition();

  const pushFilters = (next: {
    search?: string;
    status?: StudentSegmentFilter;
    courseId?: string;
    sort?: StudentSortField;
    page?: number;
  }) => {
    const sp = new URLSearchParams();
    const s = next.search ?? search;
    const st = next.status ?? status;
    const c = next.courseId ?? courseId;
    const so = next.sort ?? sort;
    const p = next.page ?? 1;
    if (s.trim()) sp.set('q', s.trim());
    if (st !== 'all') sp.set('status', st);
    if (c) sp.set('courseId', c);
    if (so !== 'created_at') sp.set('sort', so);
    if (p > 1) sp.set('page', String(p));
    router.push(`/admin/students${sp.toString() ? `?${sp.toString()}` : ''}`);
  };

  const clearFilters = () => {
    setSearch('');
    setStatus('all');
    setCourseId('');
    setSort('created_at');
    router.push('/admin/students');
  };

  const toggleAll = () => {
    if (selectedIds.length === students.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(students.map((s) => s.id));
    }
  };

  const toggleOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleExportCsv = () => {
    const headers = [
      'Student ID',
      'Name',
      'Email',
      'Phone',
      'Account Active',
      'Segment',
      'Active Enrollments',
      'Avg Progress (%)',
      'Last Activity',
      'Registered At',
    ];
    const lines = [
      headers.map(escapeCsvCell).join(','),
      ...students.map((s) =>
        [
          s.id,
          s.name,
          s.email,
          s.phone || '',
          s.isActive ? 'Active' : 'Suspended',
          s.segment,
          s.activeEnrollments,
          s.avgProgress,
          s.lastActivityAt || 'Never',
          s.createdAt,
        ]
          .map(escapeCsvCell)
          .join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ysm-students-page-${page}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleBulkExecute = async () => {
    if (selectedIds.length === 0) return;
    const labelMap = {
      enroll: `grant enrollment for ${selectedIds.length} student(s)`,
      revoke: `revoke course access for ${selectedIds.length} student(s)`,
      activate: `activate ${selectedIds.length} student account(s)`,
      suspend: `suspend ${selectedIds.length} student account(s)`,
      email: `send email to ${selectedIds.length} student(s)`,
    };
    const confirmed = await dialog.confirm({
      title: 'Confirm Bulk Action',
      message: `Are you sure you want to ${labelMap[bulkAction]}?`,
      confirmLabel: 'Proceed',
      cancelLabel: 'Cancel',
      tone: bulkAction === 'revoke' || bulkAction === 'suspend' ? 'danger' : 'primary',
    });
    if (!confirmed) return;

    startTransition(async () => {
      setFeedback(null);
      if (bulkAction === 'enroll') {
        const res = await bulkEnrollStudentsAction(selectedIds, bulkCourseId);
        setFeedback({
          type: res.failed.length === 0 ? 'ok' : 'err',
          text: `Bulk enroll complete: ${res.succeeded} succeeded, ${res.failed.length} failed.`,
          failures: res.failed,
        });
      } else if (bulkAction === 'revoke') {
        const res = await bulkRevokeStudentsAction(selectedIds, bulkCourseId);
        setFeedback({
          type: res.failed.length === 0 ? 'ok' : 'err',
          text: `Bulk revoke complete: ${res.succeeded} succeeded, ${res.failed.length} failed.`,
          failures: res.failed,
        });
      } else if (bulkAction === 'activate' || bulkAction === 'suspend') {
        const res = await bulkUpdateStudentAccountStatusAction(
          selectedIds,
          bulkAction === 'activate'
        );
        setFeedback({
          type: res.failed.length === 0 ? 'ok' : 'err',
          text: `Bulk account update: ${res.succeeded} succeeded, ${res.failed.length} failed.`,
          failures: res.failed,
        });
      } else if (bulkAction === 'email') {
        const res = await bulkEmailStudentsAction({
          studentIds: selectedIds,
          subject: emailSubject,
          message: emailMessage,
        });
        setFeedback({
          type: res.failed.length === 0 ? 'ok' : 'err',
          text: `Bulk email complete: ${res.succeeded} accepted by SMTP, ${res.failed.length} failed.`,
          failures: res.failed,
        });
      }
      setSelectedIds([]);
      router.refresh();
    });
  };

  const handleGrantSingle = (e: React.FormEvent) => {
    e.preventDefault();
    if (!grantEmail.trim() || !grantCourseId) return;
    startTransition(async () => {
      const res = await manualEnrollStudentAction(grantEmail.trim(), grantCourseId);
      if (res.success) {
        setGrantModalOpen(false);
        setGrantEmail('');
        setFeedback({ type: 'ok', text: `Granted enrollment to ${grantEmail.trim()}.` });
        router.refresh();
      } else {
        setFeedback({ type: 'err', text: res.error || 'Could not grant enrollment.' });
      }
    });
  };

  const kpiCards = [
    { label: 'Total Students', value: kpis.totalStudents, filter: 'all' as const },
    { label: 'Active Learners', value: kpis.activeStudents, filter: 'active' as const },
    { label: 'Inactive', value: kpis.inactiveStudents, filter: 'inactive' as const },
    { label: 'At-Risk', value: kpis.atRiskStudents, filter: 'at_risk' as const },
    { label: 'Completed', value: kpis.completedStudents, filter: 'completed' as const },
    { label: 'Recent (30d)', value: kpis.recentStudents, filter: 'recent' as const },
  ];

  return (
    <div className="p-6 sm:p-8 lg:p-10 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[#E3ECEA]">
        <div>
          <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#176B68] block mb-1">
            Operations • Student 360° Directory
          </span>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#111817]">
            Student Management
          </h1>
          <p className="text-xs sm:text-sm text-[#586765] mt-1">
            Segment learners, inspect 360° profiles, manage course entitlements, and execute audited bulk actions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-4 py-2 rounded-lg border border-[#E3ECEA] bg-white hover:bg-[#F8FAFA] text-xs font-semibold text-[#111817] cursor-pointer"
          >
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => setGrantModalOpen(true)}
            className="px-4 py-2 rounded-lg bg-[#176B68] hover:bg-[#104E4D] text-white text-xs font-bold cursor-pointer"
          >
            + Grant Enrollment
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {kpiCards.map((card) => {
          const active = status === card.filter;
          return (
            <button
              key={card.label}
              type="button"
              onClick={() => {
                setStatus(card.filter);
                pushFilters({ status: card.filter, page: 1 });
              }}
              className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                active
                  ? 'bg-[#EBF7F5] border-[#176B68]'
                  : 'bg-white border-[#E3ECEA] hover:border-[#176B68]/40'
              }`}
            >
              <div className="text-[10.5px] font-mono uppercase text-[#586765]">{card.label}</div>
              <div className="text-2xl font-bold text-[#111817] mt-1">{card.value}</div>
            </button>
          );
        })}
      </div>

      {feedback && (
        <div
          className={`p-4 rounded-xl text-xs border space-y-1.5 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
              : 'bg-rose-50 text-rose-900 border-rose-200'
          }`}
        >
          <div className="font-semibold">{feedback.text}</div>
          {feedback.failures && feedback.failures.length > 0 && (
            <ul className="list-disc pl-5 space-y-0.5">
              {feedback.failures.map((f, idx) => (
                <li key={idx}>
                  {f.studentId}: {f.reason}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Search, Filter & Sort Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          pushFilters({ page: 1 });
        }}
        className="bg-white p-4 rounded-2xl border border-[#E3ECEA] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3"
      >
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name, email, phone..."
          className="h-10 px-3 rounded-lg border border-[#E3ECEA] text-xs text-[#111817] lg:col-span-2"
        />
        <select
          value={courseId}
          onChange={(e) => {
            setCourseId(e.target.value);
            pushFilters({ courseId: e.target.value, page: 1 });
          }}
          className="h-10 px-3 rounded-lg border border-[#E3ECEA] text-xs bg-white"
        >
          <option value="">All Courses</option>
          {courses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </select>
        <select
          value={sort}
          onChange={(e) => {
            const v = e.target.value as StudentSortField;
            setSort(v);
            pushFilters({ sort: v, page: 1 });
          }}
          className="h-10 px-3 rounded-lg border border-[#E3ECEA] text-xs bg-white"
        >
          <option value="created_at">Sort: Registration Date</option>
          <option value="name">Sort: Name (A–Z)</option>
          <option value="last_activity">Sort: Last Activity</option>
          <option value="progress">Sort: Progress (%)</option>
        </select>
        <div className="flex gap-2">
          <button
            type="submit"
            className="flex-1 h-10 rounded-lg bg-[#176B68] text-white text-xs font-bold cursor-pointer"
          >
            Apply
          </button>
          <button
            type="button"
            onClick={clearFilters}
            className="px-3 h-10 rounded-lg border border-[#E3ECEA] text-xs font-semibold text-[#586765] cursor-pointer"
          >
            Clear
          </button>
        </div>
      </form>

      {/* Bulk Actions Toolbar */}
      {selectedIds.length > 0 && (
        <div className="bg-[#081716] text-white p-4 rounded-2xl space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="font-bold">
              {selectedIds.length} student(s) selected
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={bulkAction}
                onChange={(e) =>
                  setBulkAction(e.target.value as typeof bulkAction)
                }
                className="h-9 px-3 rounded-lg bg-[#102E2D] border border-white/20 text-white"
              >
                <option value="enroll">Bulk Enroll in Course</option>
                <option value="revoke">Bulk Revoke Course Access</option>
                <option value="activate">Bulk Activate Accounts</option>
                <option value="suspend">Bulk Suspend Accounts</option>
                <option value="email">Bulk Send Email (Gmail SMTP)</option>
              </select>

              {(bulkAction === 'enroll' || bulkAction === 'revoke') && (
                <select
                  value={bulkCourseId}
                  onChange={(e) => setBulkCourseId(e.target.value)}
                  className="h-9 px-3 rounded-lg bg-[#102E2D] border border-white/20 text-white"
                >
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                disabled={isPending}
                onClick={handleBulkExecute}
                className="h-9 px-4 rounded-lg bg-[#16B6B8] text-[#081716] font-bold cursor-pointer disabled:opacity-60"
              >
                {isPending ? 'Running...' : 'Execute'}
              </button>
            </div>
          </div>

          {bulkAction === 'email' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-white/10">
              <input
                type="text"
                value={emailSubject}
                onChange={(e) => setEmailSubject(e.target.value)}
                placeholder="Email subject"
                className="h-9 px-3 rounded-lg bg-[#102E2D] border border-white/20 text-white placeholder:text-white/50"
              />
              <input
                type="text"
                value={emailMessage}
                onChange={(e) => setEmailMessage(e.target.value)}
                placeholder="Announcement message"
                className="h-9 px-3 rounded-lg bg-[#102E2D] border border-white/20 text-white placeholder:text-white/50"
              />
            </div>
          )}
        </div>
      )}

      {/* Directory Table */}
      <div className="rounded-2xl bg-white border border-[#E3ECEA] shadow-2xs overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[#E3ECEA] bg-[#F8FAFA] font-mono text-[10.5px] uppercase text-[#586765]">
              <th className="py-3 px-4 w-10">
                <input
                  type="checkbox"
                  checked={students.length > 0 && selectedIds.length === students.length}
                  onChange={toggleAll}
                  aria-label="Select all students on page"
                />
              </th>
              <th className="py-3 px-4">Student</th>
              <th className="py-3 px-4">Segment</th>
              <th className="py-3 px-4">Enrollments</th>
              <th className="py-3 px-4">Avg Progress</th>
              <th className="py-3 px-4">Last Activity</th>
              <th className="py-3 px-4 text-right">Profile</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E3ECEA]">
            {students.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-[#586765]">
                  No students match the current filters.
                </td>
              </tr>
            ) : (
              students.map((s) => (
                <tr key={s.id} className="hover:bg-[#F8FAFA]">
                  <td className="py-3.5 px-4">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(s.id)}
                      onChange={() => toggleOne(s.id)}
                      aria-label={`Select ${s.name}`}
                    />
                  </td>
                  <td className="py-3.5 px-4">
                    <div className="font-bold text-[#111817]">
                      {s.name}
                      {!s.isActive && (
                        <span className="ml-2 text-[10px] font-mono text-rose-700">
                          [Suspended]
                        </span>
                      )}
                    </div>
                    <div className="text-[#586765]">{s.email}</div>
                    {s.phone && <div className="text-[11px] font-mono text-[#586765]">{s.phone}</div>}
                  </td>
                  <td className="py-3.5 px-4 font-mono uppercase text-[11px] text-[#176B68] font-semibold">
                    {s.segment.replace('_', '-')}
                  </td>
                  <td className="py-3.5 px-4 font-mono">
                    {s.activeEnrollments} active / {s.totalEnrollments}
                  </td>
                  <td className="py-3.5 px-4 font-mono font-bold text-[#111817]">
                    {s.avgProgress}%
                  </td>
                  <td className="py-3.5 px-4 text-[#586765]">
                    {s.lastActivityAt
                      ? new Date(s.lastActivityAt).toLocaleDateString('en-IN')
                      : 'No activity'}
                  </td>
                  <td className="py-3.5 px-4 text-right">
                    <Link
                      href={`/admin/students/${s.id}`}
                      className="px-3 py-1.5 rounded-lg bg-[#F5F9F8] border border-[#E3ECEA] hover:border-[#176B68] text-[#176B68] font-bold"
                    >
                      View 360° &rarr;
                    </Link>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div className="flex items-center justify-between text-xs text-[#586765]">
        <span>
          Showing page {page} of {totalPages} ({totalFiltered} matching students)
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => pushFilters({ page: page - 1 })}
            className="px-3 py-1.5 rounded-lg border border-[#E3ECEA] bg-white disabled:opacity-40 cursor-pointer"
          >
            Previous
          </button>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => pushFilters({ page: page + 1 })}
            className="px-3 py-1.5 rounded-lg border border-[#E3ECEA] bg-white disabled:opacity-40 cursor-pointer"
          >
            Next
          </button>
        </div>
      </div>

      {/* Single Grant Enrollment Modal */}
      {grantModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleGrantSingle}
            className="bg-white rounded-2xl border border-[#E3ECEA] p-6 w-full max-w-md space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-[#E3ECEA] pb-3">
              <h2 className="text-base font-bold text-[#111817]">Grant Manual Enrollment</h2>
              <button
                type="button"
                onClick={() => setGrantModalOpen(false)}
                className="font-bold text-lg text-[#586765] cursor-pointer"
              >
                &times;
              </button>
            </div>
            <div>
              <label className="block font-semibold text-[#111817] mb-1">Student Email *</label>
              <input
                type="email"
                required
                value={grantEmail}
                onChange={(e) => setGrantEmail(e.target.value)}
                placeholder="student@example.com"
                className="w-full h-10 px-3 rounded-lg border border-[#E3ECEA]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#111817] mb-1">Course *</label>
              <select
                value={grantCourseId}
                onChange={(e) => setGrantCourseId(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-[#E3ECEA] bg-white"
              >
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setGrantModalOpen(false)}
                className="px-4 py-2 rounded-lg border border-[#E3ECEA] font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isPending}
                className="px-4 py-2 rounded-lg bg-[#176B68] text-white font-bold cursor-pointer"
              >
                {isPending ? 'Granting...' : 'Grant Access'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
