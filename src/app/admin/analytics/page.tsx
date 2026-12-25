import React from 'react';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth/session';
import { getAdminAnalyticsData } from '@/lib/admin/admin-queries';
import { AdminPageShell } from '@/components/admin/AdminPageShell';

export const dynamic = 'force-dynamic';

export default async function AdminAnalyticsPage() {
  const session = await getSession();
  if (!session) redirect('/login');
  if (session.user.role === 'instructor') redirect('/admin/courses');
  if (session.user.role !== 'admin') redirect('/learning');

  const data = await getAdminAnalyticsData();

  return (
    <AdminPageShell
      eyebrow="Reports & Configuration • Live Metrics"
      title="Analytics & Reports"
      description="Verified platform aggregates queried directly from PostgreSQL."
    >
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-white border border-[#E3ECEA] p-5 shadow-2xs">
          <div className="text-[11px] font-mono uppercase text-[#586765]">Total Users</div>
          <div className="text-2xl font-bold text-[#111817] mt-1">{data.totalUsers}</div>
        </div>
        <div className="rounded-2xl bg-white border border-[#E3ECEA] p-5 shadow-2xs">
          <div className="text-[11px] font-mono uppercase text-[#586765]">Active Enrollments</div>
          <div className="text-2xl font-bold text-[#176B68] mt-1">{data.totalEnrollments}</div>
        </div>
        <div className="rounded-2xl bg-white border border-[#E3ECEA] p-5 shadow-2xs">
          <div className="text-[11px] font-mono uppercase text-[#586765]">Gross Revenue</div>
          <div className="text-2xl font-bold text-[#111817] mt-1">
            ₹{data.totalRevenue.toLocaleString('en-IN')}
          </div>
        </div>
        <div className="rounded-2xl bg-white border border-[#E3ECEA] p-5 shadow-2xs">
          <div className="text-[11px] font-mono uppercase text-[#586765]">Avg Completion</div>
          <div className="text-2xl font-bold text-[#176B68] mt-1">
            {data.avgCompletionPercentage}%
          </div>
        </div>
      </div>

      <div className="rounded-2xl bg-white border border-[#E3ECEA] shadow-2xs overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[#E3ECEA] bg-[#F8FAFA] text-[11px] font-mono uppercase tracking-wider text-[#586765]">
              <th className="py-3 px-4">Course</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4">Active Enrollments</th>
              <th className="py-3 px-4">Avg Completion</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E3ECEA] text-sm">
            {data.byCourse.map((row) => (
              <tr key={row.courseId} className="hover:bg-[#F8FAFA]">
                <td className="py-3 px-4 font-semibold text-[#111817]">{row.courseTitle}</td>
                <td className="py-3 px-4 font-mono text-xs uppercase text-[#586765]">
                  {row.status}
                </td>
                <td className="py-3 px-4 font-semibold text-[#176B68]">
                  {row.activeEnrollments}
                </td>
                <td className="py-3 px-4 font-mono text-xs text-[#111817]">
                  {row.avgCompletion}%
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </AdminPageShell>
  );
}
