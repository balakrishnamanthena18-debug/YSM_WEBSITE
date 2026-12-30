import React from 'react';
import Link from 'next/link';
import { requireInstructorOrAdmin } from '@/lib/auth/authorization';
import {
  getInstructorAssignedCourses,
  getInstructorDashboardStats,
} from '@/lib/instructor/instructor-queries';
import { formatIstDateTime, NOT_RECORDED_LABEL } from '@/lib/payments/format-ist';

export const metadata = {
  title: 'Instructor Dashboard | YSM Infotech LMS',
  description: 'Monitor assigned courses, active batches, student enrollments, and course completion.',
};

export const dynamic = 'force-dynamic';

export default async function InstructorDashboardPage() {
  const user = await requireInstructorOrAdmin();
  const [stats, courses] = await Promise.all([
    getInstructorDashboardStats(user.id, user.role),
    getInstructorAssignedCourses(user.id, user.role),
  ]);

  const metrics = [
    { label: 'Assigned Courses', value: stats.assignedCoursesCount.toLocaleString('en-IN') },
    { label: 'Active Batches', value: stats.activeBatchesCount.toLocaleString('en-IN') },
    { label: 'Enrolled Students', value: stats.enrolledStudentsCount.toLocaleString('en-IN') },
    { label: 'Average Completion', value: `${stats.averageCompletionPercent}%` },
  ];

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#D7E7ED]">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="w-2 h-2 rounded-full bg-[#0EA5B7]" />
            <span className="font-mono text-[11px] font-bold text-[#094860] uppercase tracking-wider">
              Instructor Portal
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#082F3A] tracking-tight">
            Welcome, {user.name}
          </h1>
          <p className="text-xs sm:text-[13px] text-[#4C6670] mt-1">
            {user.role === 'admin'
              ? 'Viewing universal instructor summary (administrator scope).'
              : 'Scoped strictly to your assigned courses and active student cohorts.'}
          </p>
        </div>

        <Link
          href="/instructor/courses"
          className="inline-flex items-center justify-center h-10 px-5 rounded-xl bg-[#094860] hover:bg-[#073649] text-white text-xs font-semibold transition-colors"
        >
          View Assigned Courses &rarr;
        </Link>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {metrics.map((m) => (
          <div
            key={m.label}
            className="bg-white rounded-2xl border border-[#D7E7ED] p-4 sm:p-5 shadow-2xs"
          >
            <span className="font-mono text-[10.5px] uppercase tracking-wide text-[#556D76] block">
              {m.label}
            </span>
            <span className="text-2xl sm:text-3xl font-extrabold text-[#082F3A] tabular-nums mt-1 block">
              {m.value}
            </span>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Recent Course Activity */}
        <section className="xl:col-span-2 bg-white rounded-2xl border border-[#D7E7ED] overflow-hidden shadow-2xs">
          <div className="px-5 py-4 border-b border-[#D7E7ED] bg-[#F8FCFD]">
            <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-[#094860]">
              Recent Course Activity
            </h2>
          </div>
          {stats.recentActivity.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#4C6670]">
              No active student activity recorded for your assigned courses yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left min-w-[540px]">
                <thead className="bg-[#F2F8FA] text-[#4C6670] font-mono uppercase text-[10px] border-b border-[#D7E7ED]">
                  <tr>
                    <th className="py-2.5 px-4">Student</th>
                    <th className="py-2.5 px-4">Course</th>
                    <th className="py-2.5 px-4">Progress</th>
                    <th className="py-2.5 px-4">Last Active (IST)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E3EEF2]">
                  {stats.recentActivity.map((act) => (
                    <tr key={act.id} className="hover:bg-[#F8FCFD]">
                      <td className="py-3 px-4 font-semibold text-[#082F3A]">{act.studentName}</td>
                      <td className="py-3 px-4 text-[#4C6670]">{act.courseTitle}</td>
                      <td className="py-3 px-4 font-mono font-semibold text-[#094860]">
                        {act.completionPercentage}%
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-[#556D76]">
                        {act.lastAccessedAt ? formatIstDateTime(act.lastAccessedAt) : NOT_RECORDED_LABEL}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Assigned Courses Preview */}
        <section className="bg-white rounded-2xl border border-[#D7E7ED] overflow-hidden shadow-2xs">
          <div className="px-5 py-4 border-b border-[#D7E7ED] bg-[#F8FCFD] flex items-center justify-between">
            <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-[#094860]">
              Your Courses
            </h2>
            <Link href="/instructor/courses" className="text-[11px] font-semibold text-[#094860] hover:underline">
              All
            </Link>
          </div>
          {courses.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#4C6670]">
              No courses are currently assigned to your account.
            </div>
          ) : (
            <ul className="divide-y divide-[#E3EEF2]">
              {courses.slice(0, 5).map((course) => (
                <li key={course.id} className="p-4 space-y-1">
                  <div className="font-bold text-xs text-[#082F3A]">{course.title}</div>
                  <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-[#556D76]">
                    <span>{course.enrolledStudents} students</span>
                    <span>&bull;</span>
                    <span>{course.avgCompletion}% avg</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
