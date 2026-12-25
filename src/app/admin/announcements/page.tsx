import React from 'react';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth/session';
import { getAllCourses } from '@/lib/db';
import { getAdminAnnouncementsData } from '@/lib/admin/admin-queries';
import { AdminPageShell } from '@/components/admin/AdminPageShell';
import { AdminAnnouncementsClient } from '@/components/admin/AdminAnnouncementsClient';

export const dynamic = 'force-dynamic';

export default async function AdminAnnouncementsPage() {
  const session = await getSession();
  if (!session) redirect('/login');
  if (session.user.role === 'instructor') redirect('/admin/courses');
  if (session.user.role !== 'admin') redirect('/learning');

  const [data, courses] = await Promise.all([
    getAdminAnnouncementsData(),
    getAllCourses(),
  ]);

  return (
    <AdminPageShell
      eyebrow="Communication • Broadcasts"
      title="Announcements"
      description="Create, schedule, publish, archive, and optionally email targeted LMS announcements."
    >
      <AdminAnnouncementsClient
        migrationPending={data.migrationPending}
        announcements={data.announcements}
        courses={courses.map((c) => ({ id: c.id, title: c.title }))}
      />
    </AdminPageShell>
  );
}
