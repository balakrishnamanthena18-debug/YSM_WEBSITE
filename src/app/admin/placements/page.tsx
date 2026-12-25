import React from 'react';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth/session';
import { getAdminPlacementsData } from '@/lib/placements/placement-queries';
import { AdminPageShell } from '@/components/admin/AdminPageShell';
import { AdminPlacementsClient } from '@/components/admin/AdminPlacementsClient';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Placement Management | YSM Infotech Admin',
};

export default async function AdminPlacementsPage() {
  const session = await getSession();
  if (!session) redirect('/login');
  if (session.user.role === 'instructor') redirect('/admin/courses');
  if (session.user.role !== 'admin') redirect('/learning');

  const data = await getAdminPlacementsData();

  return (
    <AdminPageShell
      eyebrow="Academic Management"
      title="Placement Management"
      description="Manage verified graduate placement profiles, company logos, and public homepage visibility."
    >
      <AdminPlacementsClient
        initialProfiles={data.profiles}
        courses={data.courses}
        counts={data.counts}
        migrationPending={data.migrationPending}
      />
    </AdminPageShell>
  );
}
