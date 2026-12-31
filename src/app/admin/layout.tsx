import React from 'react';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth/session';
import { logoutAction } from '@/app/actions/auth';
import { AdminSidebarNav } from '@/components/admin/AdminSidebarNav';

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSession();

  if (!session) {
    redirect('/login');
  }

  if (session.user.role !== 'admin' && session.user.role !== 'instructor') {
    redirect('/learning');
  }

  const { user } = session;
  // Preserve explicit server-side role gate for Commerce routes (/admin/orders, /admin/coupons)
  const canAccessCommerce = user.role === 'admin' && (
    true
  );

  return (
    <div className="min-h-screen bg-[#F8FAFA] text-[#111817] flex flex-col lg:flex-row">
      <AdminSidebarNav
        isAdmin={canAccessCommerce}
        userName={user.name}
        userEmail={user.email}
        logoutAction={logoutAction}
      />

      {/* Main Admin Viewport Area */}
      <main className="flex-1 min-w-0 overflow-y-auto">{children}</main>
    </div>
  );
}
