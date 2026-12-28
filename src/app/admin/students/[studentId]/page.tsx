import React from 'react';
import { notFound, redirect } from 'next/navigation';
import { getSession } from '@/lib/auth/session';
import { getStudent360Profile } from '@/lib/admin/student-queries';
import { getGrantEnrollmentCatalogData } from '@/lib/admin/enrollment-catalog';
import { getStudentEngagementFor360 } from '@/lib/admin/engagement-queries';
import { getAdminStudentSecuritySummary } from '@/lib/auth/session-mfa-store';
import { Student360Client } from '@/components/admin/Student360Client';

export const dynamic = 'force-dynamic';

export default async function AdminStudent360Page({
  params,
}: {
  params: Promise<{ studentId: string }>;
}) {
  const session = await getSession();
  if (!session) redirect('/login');
  if (session.user.role === 'instructor') redirect('/admin/courses');
  if (session.user.role !== 'admin') redirect('/learning');

  const { studentId } = await params;
  const [data, engagement, securitySummary, enrollmentCatalog] = await Promise.all([
    getStudent360Profile(studentId),
    getStudentEngagementFor360(studentId),
    getAdminStudentSecuritySummary(studentId),
    getGrantEnrollmentCatalogData(),
  ]);
  if (!data) notFound();

  return (
    <Student360Client
      data={data}
      engagement={engagement}
      securitySummary={securitySummary}
      enrollmentCourses={enrollmentCatalog.courses}
      enrollmentBatches={enrollmentCatalog.batches}
    />
  );
}
