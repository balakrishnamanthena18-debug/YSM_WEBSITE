import React from 'react';
import Link from 'next/link';
import { requireInstructorOrAdmin } from '@/lib/auth/authorization';
import {
  getInstructorAssignedCourses,
  getInstructorStudentsPage,
} from '@/lib/instructor/instructor-queries';
import { formatIstDateTime, NOT_RECORDED_LABEL } from '@/lib/payments/format-ist';

export const metadata = {
  title: 'Students | YSM Instructor Portal',
  description: 'Scoped student roster and progress monitoring for assigned courses.',
};

export const dynamic = 'force-dynamic';

export default async function InstructorStudentsPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | undefined>>;
}) {
  const user = await requireInstructorOrAdmin();
  const sp = searchParams ? await searchParams : {};
  const page = Math.max(1, Number.parseInt(sp.page || '1', 10) || 1);
  const below80Only = sp.below80 === '1';

  const [courses, pageData] = await Promise.all([
    getInstructorAssignedCourses(user.id, user.role),
    getInstructorStudentsPage(user.id, user.role, {
      search: sp.search || undefined,
      courseId: sp.courseId || undefined,
      status: sp.status || undefined,
      below80Only,
      page,
      pageSize: 25,
    }),
  ]);

  const buildPageHref = (targetPage: number) => {
    const q = new URLSearchParams();
    if (sp.search) q.set('search', sp.search);
    if (sp.courseId) q.set('courseId', sp.courseId);
    if (sp.status) q.set('status', sp.status);
    if (below80Only) q.set('below80', '1');
    q.set('page', String(targetPage));
    return `/instructor/students?${q.toString()}`;
  };

  const exportQs = new URLSearchParams();
  if (sp.search) exportQs.set('search', sp.search);
  if (sp.courseId) exportQs.set('courseId', sp.courseId);
  if (sp.status) exportQs.set('status', sp.status);
  if (below80Only) exportQs.set('below80', '1');
  const exportHref = `/api/instructor/students/export${exportQs.toString() ? `?${exportQs.toString()}` : ''}`;

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6">
      <div className="pb-5 border-b border-[#D7E7ED] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="w-2 h-2 rounded-full bg-[#0EA5B7]" />
            <span className="font-mono text-[11px] font-bold text-[#094860] uppercase tracking-wider">
              Scoped Roster
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#082F3A] tracking-tight">
            Enrolled Students
          </h1>
          <p className="text-xs text-[#4C6670] mt-1">
            Showing only learners enrolled in your assigned courses. Payment and account credentials are excluded.
          </p>
        </div>
        <a
          href={exportHref}
          className="inline-flex items-center justify-center h-9 px-4 rounded-lg bg-[#094860] hover:bg-[#073649] text-white text-xs font-semibold shrink-0"
        >
          Export Progress CSV
        </a>
      </div>

      {/* Filters */}
      <form
        method="GET"
        action="/instructor/students"
        className="bg-white rounded-2xl border border-[#D7E7ED] p-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3"
      >
        <input
          type="search"
          name="search"
          defaultValue={sp.search || ''}
          placeholder="Search student or course..."
          className="h-9 px-3 rounded-lg border border-[#D7E7ED] text-xs"
        />
        <select
          name="courseId"
          defaultValue={sp.courseId || ''}
          className="h-9 px-2.5 rounded-lg border border-[#D7E7ED] text-xs bg-white"
        >
          <option value="">All Assigned Courses</option>
          {courses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </select>
        <select
          name="status"
          defaultValue={sp.status || ''}
          className="h-9 px-2.5 rounded-lg border border-[#D7E7ED] text-xs bg-white"
        >
          <option value="">All Statuses</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
          <option value="expired">Expired</option>
        </select>
        <label className="inline-flex items-center gap-2 text-xs text-[#082F3A] px-2">
          <input type="checkbox" name="below80" value="1" defaultChecked={below80Only} />
          Below 80% completion
        </label>
        <div className="flex gap-2">
          <button
            type="submit"
            className="flex-1 h-9 rounded-lg bg-[#094860] hover:bg-[#073649] text-white text-xs font-semibold cursor-pointer"
          >
            Apply
          </button>
          <Link
            href="/instructor/students"
            className="h-9 px-3 inline-flex items-center rounded-lg border border-[#D7E7ED] text-xs font-semibold text-[#4C6670]"
          >
            Clear
          </Link>
        </div>
      </form>

      {/* Roster Table */}
      <div className="overflow-x-auto bg-white rounded-2xl border border-[#D7E7ED]">
        <table className="w-full text-xs text-left min-w-[680px]">
          <thead className="bg-[#F2F8FA] text-[#4C6670] font-mono uppercase text-[10px] border-b border-[#D7E7ED]">
            <tr>
              <th className="py-3 px-4">Student Name</th>
              <th className="py-3 px-4">Assigned Course</th>
              <th className="py-3 px-4">Batch</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4">Completion</th>
              <th className="py-3 px-4">Last Activity (IST)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E3EEF2]">
            {pageData.items.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-[#4C6670]">
                  No enrolled students match your filters.
                </td>
              </tr>
            ) : (
              pageData.items.map((row) => (
                <tr key={row.enrollmentId} className="hover:bg-[#F8FCFD]">
                  <td className="py-3 px-4 font-semibold text-[#082F3A]">{row.studentName}</td>
                  <td className="py-3 px-4 text-[#094860] font-medium">
                    <Link href={`/instructor/courses/${row.courseId}`} className="hover:underline">
                      {row.courseTitle}
                    </Link>
                  </td>
                  <td className="py-3 px-4 text-[#4C6670]">{row.batchTitle || 'Self-Paced'}</td>
                  <td className="py-3 px-4 font-mono uppercase text-[10.5px]">{row.status}</td>
                  <td className="py-3 px-4 font-mono font-bold">
                    <span className={row.completionPercentage < 80 ? 'text-amber-700' : 'text-[#094860]'}>
                      {row.completionPercentage}%
                    </span>
                  </td>
                  <td className="py-3 px-4 font-mono text-[11px] text-[#556D76]">
                    {row.lastAccessedAt ? formatIstDateTime(row.lastAccessedAt) : NOT_RECORDED_LABEL}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div className="flex items-center justify-between text-xs text-[#4C6670] font-mono">
        <span>
          Showing {pageData.items.length} of {pageData.total} student(s) &bull; Page {pageData.page} of {pageData.totalPages}
        </span>
        <div className="flex gap-2">
          {pageData.page > 1 && (
            <Link
              href={buildPageHref(pageData.page - 1)}
              className="px-3 py-1.5 rounded-lg border border-[#D7E7ED] bg-white font-semibold"
            >
              &larr; Prev
            </Link>
          )}
          {pageData.page < pageData.totalPages && (
            <Link
              href={buildPageHref(pageData.page + 1)}
              className="px-3 py-1.5 rounded-lg border border-[#D7E7ED] bg-white font-semibold"
            >
              Next &rarr;
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
