import React from 'react';
import type { Metadata } from 'next';
import { requireInstructorOrAdmin } from '@/lib/auth/authorization';
import { InstructorSidebar } from '@/components/instructor/InstructorSidebar';

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

export default async function InstructorLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requireInstructorOrAdmin();

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#F2F8FA]">
      <InstructorSidebar instructorName={user.name} instructorRole={user.role} />
      <main className="flex-1 min-w-0">{children}</main>
    </div>
  );
}
