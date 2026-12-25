import React from 'react';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth/session';
import { getAdminStudentProgressList } from '@/lib/admin/admin-queries';
import { AdminPageShell } from '@/components/admin/AdminPageShell';

export const dynamic = 'force-dynamic';

export default async function AdminProgressPage() {
  const session = await getSession();
  if (!session) redirect('/login');
  if (session.user.role !== 'admin' && session.user.role !== 'instructor') {
    redirect('/learning');
  }

  const instructorFilter =
    session.user.role === 'instructor' ? session.user.id : undefined;
  const rows = await getAdminStudentProgressList(instructorFilter);

  return (
    <AdminPageShell
      eyebrow="Academic Management • Learner Completion"
      title="Student Progress"
      description="Real-time lesson completion and course progress tracked in PostgreSQL (course_progress)."
    >
      <div className="rounded-2xl bg-white border border-[#E3ECEA] shadow-2xs overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[#E3ECEA] bg-[#F8FAFA] text-[11px] font-mono uppercase tracking-wider text-[#586765]">
              <th className="py-3 px-4">Student</th>
              <th className="py-3 px-4">Course</th>
              <th className="py-3 px-4">Lessons Completed</th>
              <th className="py-3 px-4">Completion</th>
              <th className="py-3 px-4">Last Activity</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E3ECEA] text-sm">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-10 text-center text-sm text-[#586765]">
                  No student progress records found yet.
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.id} className="hover:bg-[#F8FAFA]">
                  <td className="py-3 px-4">
                    <div className="font-semibold text-[#111817]">{r.studentName}</div>
                    <div className="text-xs text-[#586765]">{r.studentEmail}</div>
                  </td>
                  <td className="py-3 px-4 font-medium text-[#111817]">{r.courseTitle}</td>
                  <td className="py-3 px-4 text-xs text-[#586765]">
                    {r.completedLessonsCount} / {r.totalLessonsCount}
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-2.5">
                      <div className="w-24 h-2 rounded-full bg-[#E3ECEA] overflow-hidden">
                        <div
                          className="h-full bg-[#176B68]"
                          style={{ width: `${Math.min(100, r.progressPercentage)}%` }}
                        />
                      </div>
                      <span className="font-mono text-xs font-bold text-[#111817]">
                        {r.progressPercentage}%
                      </span>
                    </div>
                  </td>
                  <td className="py-3 px-4 text-xs text-[#586765]">
                    {new Date(r.updatedAt).toLocaleDateString('en-IN')}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </AdminPageShell>
  );
}
