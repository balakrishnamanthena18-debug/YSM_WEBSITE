import React from 'react';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth/session';
import { getAllCourses, getLiveBatches } from '@/lib/db';
import { filterAndOrderApprovedCourses } from '@/lib/catalog/approved-courses';
import { getAdminEnrollmentsList } from '@/lib/admin/admin-queries';
import { AdminPageShell } from '@/components/admin/AdminPageShell';
import { AdminEnrollmentsClient } from '@/components/admin/AdminEnrollmentsClient';

export const dynamic = 'force-dynamic';

export default async function AdminEnrollmentsPage() {
  const session = await getSession();
  if (!session) redirect('/login');
  if (session.user.role === 'instructor') redirect('/admin/courses');
  if (session.user.role !== 'admin') redirect('/learning');

  const [enrollments, courses, batches] = await Promise.all([
    getAdminEnrollmentsList(),
    getAllCourses(),
    getLiveBatches(),
  ]);

  const approvedCourses = filterAndOrderApprovedCourses(courses);

  return (
    <AdminPageShell
      eyebrow="Operations • Access Control"
      title="Enrollments & Access"
      description="View active and revoked course entitlements, grant manual E-Learning or Live Training access, or revoke student enrollments."
    >
      <AdminEnrollmentsClient
        initialEnrollments={enrollments}
        courses={approvedCourses.map((c) => ({
          id: c.id,
          title: c.title,
          deliveryType: c.deliveryType,
          supportsELearning: c.supportsELearning ?? c.deliveryType === 'RECORDED_SELF_PACED',
          supportsLiveTraining: c.supportsLiveTraining ?? c.deliveryType === 'LIVE_INSTRUCTOR_LED',
        }))}
        batches={batches.map((b) => ({
          id: b.id,
          courseId: b.courseId,
          batchCode: b.batchCode,
          title: b.title,
          scheduleDescription: b.scheduleDescription,
          status: b.status,
        }))}
      />
    </AdminPageShell>
  );
}
