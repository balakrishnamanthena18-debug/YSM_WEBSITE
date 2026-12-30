import React from 'react';
import { requireAdmin } from '@/lib/auth/authorization';
import { getAllInstructors, getAllCourses } from '@/lib/db';
import { InstructorsManagementView } from '@/components/admin/InstructorsManagementView';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Faculty & Instructor Management | YSM Admin LMS',
  description: 'Manage accredited corporate trainers, academic mentors, and course assignments.',
};

export default async function AdminInstructorsPage() {
  const admin = await requireAdmin();
  const [instructors, courses] = await Promise.all([getAllInstructors(), getAllCourses()]);

  return (
    <div className="p-6 sm:p-8 space-y-6">
      <InstructorsManagementView
        instructors={instructors}
        courses={courses}
        currentAdminId={admin.id}
      />
    </div>
  );
}
