import React from 'react';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth/session';
import { getAllCourses } from '@/lib/db';
import { getAdminEnrollmentsList } from '@/lib/admin/admin-queries';
import { AdminPageShell } from '@/components/admin/AdminPageShell';
import { AdminEnrollmentsClient } from '@/components/admin/AdminEnrollmentsClient';

export const dynamic = 'force-dynamic';

export default async function AdminEnrollmentsPage() {
  const session = await getSession();
  if (!session) redirect('/login');
  if (session.user.role === 'instructor') redirect('/admin/courses');
  if (session.user.role !== 'admin') redirect('/learning');

  const [enrollments, courses] = await Promise.all([
    getAdminEnrollmentsList(),
    getAllCourses(),
  ]);

  return (
    <AdminPageShell
      eyebrow="Operations • Access Control"
      title="Enrollments & Access"
      description="View active and revoked course entitlements, grant manual access, or revoke student enrollments."
    >
      <AdminEnrollmentsClient
        initialEnrollments={enrollments}
        courses={courses.map((c) => ({ id: c.id, title: c.title }))}
      />
    </AdminPageShell>
  );
}
