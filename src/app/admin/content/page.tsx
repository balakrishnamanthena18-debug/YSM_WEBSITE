import React from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth/session';
import { ALL_12_COURSES } from '@/data/programs';
import { siteConfig } from '@/data/site';
import { AdminPageShell, PendingSchemaNotice } from '@/components/admin/AdminPageShell';

export const dynamic = 'force-dynamic';

export default async function AdminContentPage() {
  const session = await getSession();
  if (!session) redirect('/login');
  if (session.user.role === 'instructor') redirect('/admin/courses');
  if (session.user.role !== 'admin') redirect('/learning');

  return (
    <AdminPageShell
      eyebrow="Reports & Configuration • Public Catalog"
      title="Website Content"
      description="Active public brand configuration and specialized catalog tracks."
      actions={
        <Link
          href="/"
          target="_blank"
          className="px-4 py-2 rounded-lg bg-[#176B68] hover:bg-[#104E4D] text-white text-xs font-bold transition-colors"
        >
          View Public Site &rarr;
        </Link>
      }
    >
      <div className="rounded-2xl bg-white border border-[#E3ECEA] p-5 shadow-2xs space-y-3">
        <div className="text-xs font-mono uppercase text-[#176B68] font-bold">
          Site Identity (src/data/site.ts)
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div>
            <span className="text-[#586765] block">Organization</span>
            <strong className="text-[#111817]">{siteConfig.name}</strong>
          </div>
          <div>
            <span className="text-[#586765] block">Certification</span>
            <strong className="text-[#111817]">{siteConfig.certification}</strong>
          </div>
          <div>
            <span className="text-[#586765] block">Public Catalog Tracks</span>
            <strong className="text-[#111817]">{ALL_12_COURSES.length} Tracks</strong>
          </div>
        </div>
      </div>

      <PendingSchemaNotice
        moduleName="Dynamic CMS Content Editor"
        reason="Your live public website and catalog tracks remain active and are currently maintained in version-controlled modules. A self-service Admin CMS editor for editing marketing copy directly inside the dashboard is outside the current release scope and is planned for an upcoming development phase."
        requiredTable="Self-service website content & section management"
      />
    </AdminPageShell>
  );
}
