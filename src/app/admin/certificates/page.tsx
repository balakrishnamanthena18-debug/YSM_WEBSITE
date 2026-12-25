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

  const data = await getAdminCertificatesData();

  return (
    <AdminPageShell
      eyebrow="Academic Management • Credentials"
      title="Certificates"
      description="Manage course completion eligibility, issue verified certificates, download PDFs, and audit revocations."
    >
      <AdminCertificatesClient
        migrationPending={data.migrationPending}
        certificates={data.certificates}
        eligibleStudents={data.eligibleStudents}
      />
    </AdminPageShell>
  );
}
