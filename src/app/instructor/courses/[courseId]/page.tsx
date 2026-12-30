import React from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireCourseOwnership } from '@/lib/auth/authorization';
import { getInstructorCourseWorkspace } from '@/lib/instructor/instructor-queries';
import { formatIstDateTime, NOT_RECORDED_LABEL } from '@/lib/payments/format-ist';

export const dynamic = 'force-dynamic';

export default async function InstructorCourseWorkspacePage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}) {
  const { courseId } = await params;

  let user;
  try {
    const ownership = await requireCourseOwnership(courseId);
    user = ownership.user;
  } catch {
    redirect('/instructor/courses');
  }

  const workspace = await getInstructorCourseWorkspace(user.id, user.role, courseId);
  if (!workspace) {
    redirect('/instructor/courses');
  }

  const { course, batches, sections, resources, students, below80Count } = workspace;

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6">
      <div className="pb-5 border-b border-[#D7E7ED] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="w-2 h-2 rounded-full bg-[#0EA5B7]" />
            <span className="font-mono text-[11px] font-bold text-[#094860] uppercase tracking-wider">
              Course Workspace
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#082F3A] tracking-tight">
            {course.title}
          </h1>
          <p className="text-xs text-[#4C6670] mt-1">
            {course.category} &bull; {course.isPublished ? 'Published' : 'Draft'}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            href={`/learning/courses/${course.id}`}
            className="h-9 px-4 inline-flex items-center rounded-lg bg-[#094860] hover:bg-[#073649] text-white text-xs font-semibold"
          >
            Preview Player
          </Link>
          <Link
            href="/instructor/courses"
            className="h-9 px-4 inline-flex items-center rounded-lg border border-[#D7E7ED] bg-white text-xs font-semibold text-[#082F3A]"
          >
            &larr; All Courses
          </Link>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-[#D7E7ED] p-4">
          <span className="font-mono text-[10px] uppercase text-[#556D76] block">Enrolled Students</span>
          <span className="text-2xl font-extrabold text-[#082F3A]">{course.enrolledStudents}</span>
        </div>
        <div className="bg-white rounded-xl border border-[#D7E7ED] p-4">
          <span className="font-mono text-[10px] uppercase text-[#556D76] block">Avg Completion</span>
          <span className="text-2xl font-extrabold text-[#094860]">{course.avgCompletion}%</span>
        </div>
        <div className="bg-white rounded-xl border border-[#D7E7ED] p-4">
          <span className="font-mono text-[10px] uppercase text-[#556D76] block">Below 80%</span>
          <span className="text-2xl font-extrabold text-amber-700">{below80Count}</span>
        </div>
        <div className="bg-white rounded-xl border border-[#D7E7ED] p-4">
          <span className="font-mono text-[10px] uppercase text-[#556D76] block">Active Batches</span>
          <span className="text-2xl font-extrabold text-[#082F3A]">{batches.length}</span>
        </div>
      </div>

      {/* Curriculum & Resources */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white rounded-2xl border border-[#D7E7ED] overflow-hidden">
          <div className="px-5 py-3.5 bg-[#F8FCFD] border-b border-[#D7E7ED] font-mono text-[11px] font-bold uppercase text-[#094860]">
            Curriculum Overview ({sections.length} sections)
          </div>
          {sections.length === 0 ? (
            <div className="p-6 text-xs text-[#4C6670]">No curriculum sections recorded.</div>
          ) : (
            <ul className="divide-y divide-[#E3EEF2] text-xs">
              {sections.map((s) => (
                <li key={s.id} className="px-5 py-3 flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#082F3A]">{s.title}</span>
                  <span className="font-mono text-[11px] text-[#556D76]">
                    {s.lessonCount} lesson(s) &bull; {s.isPublished ? 'Published' : 'Draft'}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="bg-white rounded-2xl border border-[#D7E7ED] overflow-hidden">
          <div className="px-5 py-3.5 bg-[#F8FCFD] border-b border-[#D7E7ED] font-mono text-[11px] font-bold uppercase text-[#094860]">
            Learning Resources ({resources.length})
          </div>
          {resources.length === 0 ? (
            <div className="p-6 text-xs text-[#4C6670]">No learning resources uploaded for this course.</div>
          ) : (
            <ul className="divide-y divide-[#E3EEF2] text-xs">
              {resources.map((r) => (
                <li key={r.id} className="px-5 py-3 flex items-center justify-between gap-2">
                  <span className="font-medium text-[#082F3A]">{r.title}</span>
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-[10.5px] uppercase text-[#556D76]">
                      {r.fileExtension}
                    </span>
                    <a
                      href={`/api/learning/resources/${r.id}/download`}
                      className="text-[#094860] font-semibold hover:underline"
                    >
                      Download
                    </a>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Student Progress Summary */}
      <section className="bg-white rounded-2xl border border-[#D7E7ED] overflow-hidden">
        <div className="px-5 py-3.5 bg-[#F8FCFD] border-b border-[#D7E7ED] font-mono text-[11px] font-bold uppercase text-[#094860]">
          Student Progress Summary
        </div>
        {students.length === 0 ? (
          <div className="p-6 text-xs text-[#4C6670]">No students enrolled in this course yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left min-w-[580px]">
              <thead className="bg-[#F2F8FA] text-[#4C6670] font-mono uppercase text-[10px] border-b border-[#D7E7ED]">
                <tr>
                  <th className="py-2.5 px-4">Student</th>
                  <th className="py-2.5 px-4">Batch</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4">Completion</th>
                  <th className="py-2.5 px-4">Last Active (IST)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3EEF2]">
                {students.map((st) => (
                  <tr key={st.enrollmentId}>
                    <td className="py-3 px-4 font-semibold text-[#082F3A]">{st.studentName}</td>
                    <td className="py-3 px-4 text-[#4C6670]">{st.batchTitle || 'Self-Paced'}</td>
                    <td className="py-3 px-4 font-mono uppercase text-[10.5px]">{st.status}</td>
                    <td className="py-3 px-4 font-mono font-bold">
                      <span className={st.completionPercentage < 80 ? 'text-amber-700' : 'text-[#094860]'}>
                        {st.completionPercentage}%
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-[#556D76]">
                      {st.lastAccessedAt ? formatIstDateTime(st.lastAccessedAt) : NOT_RECORDED_LABEL}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
