import React from 'react';
import { requireInstructorOrAdmin } from '@/lib/auth/authorization';
import { getPool } from '@/lib/db/postgres';
import { getInstructorAssignedCourses } from '@/lib/instructor/instructor-queries';
import { InstructorProfileClient } from '@/components/instructor/InstructorProfileClient';

export const metadata = {
  title: 'Instructor Profile | YSM Instructor Portal',
  description: 'Manage your public display name, headline, biography, and expertise.',
};

export const dynamic = 'force-dynamic';

export default async function InstructorProfilePage() {
  const user = await requireInstructorOrAdmin();
  const pool = getPool();

  const [courses, profileRes] = await Promise.all([
    getInstructorAssignedCourses(user.id, user.role),
    pool
      ? pool
          .query<{ title: string | null; bio: string | null; expertise: string[] | null }>(
            `SELECT title, bio, expertise FROM public.instructor_profiles WHERE user_id = $1 LIMIT 1`,
            [user.id]
          )
          .catch(() => ({ rows: [] }))
      : Promise.resolve({ rows: [] }),
  ]);

  const prof = profileRes.rows[0];

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6">
      <div className="pb-5 border-b border-[#D7E7ED]">
        <div className="flex items-center gap-2 mb-1">
          <span className="w-2 h-2 rounded-full bg-[#0EA5B7]" />
          <span className="font-mono text-[11px] font-bold text-[#094860] uppercase tracking-wider">
            Account Settings
          </span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-[#082F3A] tracking-tight">
          Instructor Profile
        </h1>
        <p className="text-xs text-[#4C6670] mt-1">
          Update your display details. Role and course assignments are managed strictly by administrators.
        </p>
      </div>

      <InstructorProfileClient
        initialName={user.name}
        initialTitle={prof?.title || ''}
        initialBio={prof?.bio || ''}
        initialExpertise={Array.isArray(prof?.expertise) ? prof.expertise : []}
        email={user.email}
        role={user.role}
        assignedCoursesCount={courses.length}
      />
    </div>
  );
}
