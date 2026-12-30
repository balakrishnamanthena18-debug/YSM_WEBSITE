import React from 'react';
import Link from 'next/link';
import { requireInstructorOrAdmin } from '@/lib/auth/authorization';
import { getInstructorAssignedCourses } from '@/lib/instructor/instructor-queries';
import { formatIstDate, NOT_RECORDED_LABEL } from '@/lib/payments/format-ist';

export const metadata = {
  title: 'Assigned Courses | YSM Instructor Portal',
  description: 'View courses assigned to your instructor account, student counts, and completion rates.',
};

export const dynamic = 'force-dynamic';

function deliveryLabel(raw: string): string {
  if (raw === 'LIVE_INSTRUCTOR_LED') return 'Live Training';
  if (raw === 'RECORDED_SELF_PACED') return 'E-Learning';
  return raw;
}

export default async function InstructorCoursesPage() {
  const user = await requireInstructorOrAdmin();
  const courses = await getInstructorAssignedCourses(user.id, user.role);

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6">
      <div className="pb-5 border-b border-[#D7E7ED] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="w-2 h-2 rounded-full bg-[#0EA5B7]" />
            <span className="font-mono text-[11px] font-bold text-[#094860] uppercase tracking-wider">
              Course Assignments
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#082F3A] tracking-tight">
            Assigned Courses
          </h1>
          <p className="text-xs sm:text-[13px] text-[#4C6670] mt-1">
            Showing {courses.length} course(s) scoped strictly to your instructor permissions.
          </p>
        </div>
        <Link
          href="/instructor"
          className="inline-flex items-center justify-center h-9 px-4 rounded-lg border border-[#D7E7ED] bg-white hover:bg-[#EBF6F9] text-xs font-semibold text-[#082F3A]"
        >
          &larr; Back to Dashboard
        </Link>
      </div>

      {courses.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#D7E7ED] p-10 text-center space-y-2">
          <h2 className="text-sm font-bold text-[#082F3A]">No Assigned Courses</h2>
          <p className="text-xs text-[#4C6670]">
            Ask an administrator to assign you to a course from Admin &rarr; Instructors.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {courses.map((course) => (
            <article
              key={course.id}
              className="bg-white rounded-2xl border border-[#D7E7ED] p-5 flex flex-col justify-between gap-4 shadow-2xs"
            >
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase bg-[#E6F4F8] text-[#094860] border border-[#0EA5B7]/30">
                    {deliveryLabel(course.deliveryType)}
                  </span>
                  <span className="font-mono text-[10.5px] uppercase text-[#556D76]">
                    {course.isPublished ? 'Published' : 'Draft'}
                  </span>
                </div>
                <h2 className="text-base font-bold text-[#082F3A]">{course.title}</h2>
                <p className="text-xs text-[#4C6670]">{course.category}</p>
              </div>

              <div className="space-y-3">
                <div className="grid grid-cols-3 gap-2 p-3 rounded-xl bg-[#F2F8FA] border border-[#D7E7ED] text-center">
                  <div>
                    <div className="font-mono text-sm font-extrabold text-[#082F3A]">
                      {course.enrolledStudents}
                    </div>
                    <div className="text-[10px] text-[#556D76]">Students</div>
                  </div>
                  <div>
                    <div className="font-mono text-sm font-extrabold text-[#082F3A]">
                      {course.activeBatches}
                    </div>
                    <div className="text-[10px] text-[#556D76]">Batches</div>
                  </div>
                  <div>
                    <div className="font-mono text-sm font-extrabold text-[#094860]">
                      {course.avgCompletion}%
                    </div>
                    <div className="text-[10px] text-[#556D76]">Avg Prog.</div>
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px] font-mono text-[#556D76]">
                  <span>Updated: {course.updatedAt ? formatIstDate(course.updatedAt) : NOT_RECORDED_LABEL}</span>
                  <Link
                    href={`/instructor/courses/${course.id}`}
                    className="font-sans font-semibold text-[#094860] hover:underline"
                  >
                    Open Workspace &rarr;
                  </Link>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
