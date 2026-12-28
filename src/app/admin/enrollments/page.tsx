import React from 'react';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth/session';
import { getAdminEnrollmentsList } from '@/lib/admin/admin-queries';
import { getGrantEnrollmentCatalogData } from '@/lib/admin/enrollment-catalog';
import { AdminPageShell } from '@/components/admin/AdminPageShell';
import { AdminEnrollmentsClient } from '@/components/admin/AdminEnrollmentsClient';

export const dynamic = 'force-dynamic';

export default async function AdminEnrollmentsPage() {
  const session = await getSession();
  if (!session) redirect('/login');
  if (session.user.role === 'instructor') redirect('/admin/courses');
  if (session.user.role !== 'admin') redirect('/learning');

  const [enrollments, catalog] = await Promise.all([
    getAdminEnrollmentsList(),
    getGrantEnrollmentCatalogData(),
  ]);

  return (
    <AdminPageShell
      eyebrow="Operations • Access Control"
      title="Enrollments & Access"
      description="View active and revoked course entitlements, grant manual E-Learning or Live Training access, or revoke student enrollments."
    >
      <AdminEnrollmentsClient
        initialEnrollments={enrollments}
        courses={catalog.courses.map((c) => ({
          id: c.id,
          title: c.title,
          deliveryType: c.deliveryType,
          supportsELearning: c.supportsELearning,
          supportsLiveTraining: c.supportsLiveTraining,
        }))}
        batches={catalog.batches.map((b) => ({
          id: b.id,
          courseId: b.courseId,
          batchCode: b.batchCode,
          title: b.title,
          scheduleDescription: `${b.instructorName} • ${b.scheduleDescription}${
            b.availableSeats !== null ? ` (${b.availableSeats}/${b.maxCapacity} seats left)` : ''
          }`,
          status: b.status,
        }))}
      />
    </AdminPageShell>
  );
}
