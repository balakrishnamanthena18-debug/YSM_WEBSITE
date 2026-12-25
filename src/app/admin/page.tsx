import React from 'react';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth/session';
import { getAdminDashboardStats, getAllUsers, getAllCourses } from '@/lib/db';
import { getAcquisitionAndPaymentOverview } from '@/lib/admin/lifecycle-analytics';
import { LiveAdminDashboard } from '@/components/admin/LiveAdminDashboard';

export const metadata: Metadata = {
  title: 'Admin Operations Dashboard | YSM Infotech LMS',
  description: 'Enterprise administration, student management, and course commerce oversight.',
};

export const dynamic = 'force-dynamic';

export default async function AdminDashboardPage() {
  const session = await getSession();
  if (!session) {
    redirect('/login');
  }

  // Instructors are strictly partitioned to Course Management and cannot access financial metrics:
  if (session.user.role === 'instructor') {
    redirect('/admin/courses');
  }

  if (session.user.role !== 'admin') {
    redirect('/learning');
  }

  const [stats, users, courses, lifecycleOverview] = await Promise.all([
    getAdminDashboardStats(),
    getAllUsers(),
    getAllCourses(),
    getAcquisitionAndPaymentOverview(),
  ]);

  return (
    <LiveAdminDashboard
      initialStats={stats}
      initialUsers={users}
      initialCourses={courses}
      initialLifecycleOverview={lifecycleOverview}
    />
  );
}
