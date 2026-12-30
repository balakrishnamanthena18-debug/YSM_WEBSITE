import React from 'react';
import Link from 'next/link';
import { requireInstructorOrAdmin } from '@/lib/auth/authorization';
import { getInstructorBatches } from '@/lib/instructor/instructor-queries';
import { NOT_RECORDED_LABEL } from '@/lib/payments/format-ist';

export const metadata = {
  title: 'Batches | YSM Instructor Portal',
  description: 'Assigned live training cohorts, schedules, and student rosters.',
};

export const dynamic = 'force-dynamic';

export default async function InstructorBatchesPage() {
  const user = await requireInstructorOrAdmin();
  const batches = await getInstructorBatches(user.id, user.role);

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6">
      <div className="pb-5 border-b border-[#D7E7ED]">
        <div className="flex items-center gap-2 mb-1">
          <span className="w-2 h-2 rounded-full bg-[#0EA5B7]" />
          <span className="font-mono text-[11px] font-bold text-[#094860] uppercase tracking-wider">
            Live Cohorts
          </span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-[#082F3A] tracking-tight">
          Assigned Batches
        </h1>
        <p className="text-xs text-[#4C6670] mt-1">
          {batches.length} batch(es) scoped to your instructor permissions.
        </p>
      </div>

      {batches.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#D7E7ED] p-10 text-center text-xs text-[#4C6670]">
          No live training batches are currently assigned to you.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {batches.map((b) => (
            <article
              key={b.id}
              className="bg-white rounded-2xl border border-[#D7E7ED] p-5 space-y-4 shadow-2xs"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="font-mono text-[10.5px] font-bold text-[#094860] uppercase">
                    {b.batchCode || 'BATCH'}
                  </div>
                  <h2 className="text-base font-bold text-[#082F3A]">{b.title}</h2>
                  <Link
                    href={`/instructor/courses/${b.courseId}`}
                    className="text-xs text-[#4C6670] hover:underline"
                  >
                    {b.courseTitle}
                  </Link>
                </div>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase bg-[#E6F4F8] text-[#094860] border border-[#0EA5B7]/30">
                  {b.status}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 p-3 rounded-xl bg-[#F2F8FA] border border-[#D7E7ED] text-xs">
                <div>
                  <span className="text-[#556D76] block text-[10.5px]">Schedule</span>
                  <strong className="text-[#082F3A]">
                    {b.scheduleDescription || NOT_RECORDED_LABEL}
                  </strong>
                </div>
                <div>
                  <span className="text-[#556D76] block text-[10.5px]">Dates</span>
                  <strong className="font-mono text-[11px] text-[#082F3A]">
                    {b.startDate || 'TBD'} &ndash; {b.endDate || 'TBD'}
                  </strong>
                </div>
                <div>
                  <span className="text-[#556D76] block text-[10.5px]">Students</span>
                  <strong className="font-mono text-[#094860]">
                    {b.enrolledCount}
                    {b.maxCapacity !== null ? ` / ${b.maxCapacity}` : ''}
                  </strong>
                </div>
                <div>
                  <span className="text-[#556D76] block text-[10.5px]">Time Zone</span>
                  <strong className="font-mono text-[11px] text-[#082F3A]">
                    {b.timeZone || 'Asia/Kolkata'}
                  </strong>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="font-mono text-[10px] font-bold uppercase text-[#556D76]">
                  Batch Roster ({b.roster.length})
                </div>
                {b.roster.length === 0 ? (
                  <p className="text-xs text-[#4C6670]">No students assigned to this batch yet.</p>
                ) : (
                  <ul className="divide-y divide-[#E3EEF2] text-xs border border-[#E3EEF2] rounded-lg">
                    {b.roster.slice(0, 8).map((r) => (
                      <li key={r.studentId} className="px-3 py-1.5 flex justify-between">
                        <span className="text-[#082F3A] font-medium">{r.studentName}</span>
                        <span className="font-mono text-[10px] uppercase text-[#556D76]">{r.status}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
