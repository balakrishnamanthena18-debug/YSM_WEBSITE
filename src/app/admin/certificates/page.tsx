import React from 'react';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth/session';
import { getAdminCertificatesData } from '@/lib/admin/admin-queries';
import { AdminPageShell } from '@/components/admin/AdminPageShell';
import { AdminCertificatesClient } from '@/components/admin/AdminCertificatesClient';

export const dynamic = 'force-dynamic';

export default async function AdminCertificatesPage() {
  const session = await getSession();
  if (!session) redirect('/login');
  if (session.user.role === 'instructor') redirect('/admin/courses');
  if (session.user.role !== 'admin') redirect('/learning');

  let data: Awaited<ReturnType<typeof getAdminCertificatesData>>;
  try {
    data = await getAdminCertificatesData();
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : 'UNKNOWN';
    const message = err instanceof Error ? err.message : 'Unknown error';
    console.error('[ADMIN_CERTIFICATES_LOAD_ERROR]', { code, message });
    throw err;
  }

  return (
    <AdminPageShell
      eyebrow="Academic Management • Credentials"
      title="Certificates"
      description="Manage course completion eligibility, issue verified certificates, download PDFs, and audit revocations."
    >
      <AdminCertificatesClient
        migrationPending={data.migrationPending}
        schemaCapabilities={data.schemaCapabilities}
        certificates={data.certificates}
        eligibleStudents={data.eligibleStudents}
        manualStudents={data.manualStudents}
        manualCourses={data.manualCourses}
        manualEnrollments={data.manualEnrollments}
      />
    </AdminPageShell>
  );
}
