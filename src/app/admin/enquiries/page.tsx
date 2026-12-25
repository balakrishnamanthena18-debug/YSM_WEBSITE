import React from 'react';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth/session';
import { getValidatedSmtpConfig } from '@/lib/email/mailer';
import { AdminPageShell, PendingSchemaNotice } from '@/components/admin/AdminPageShell';

export const dynamic = 'force-dynamic';

export default async function AdminEnquiriesPage() {
  const session = await getSession();
  if (!session) redirect('/login');
  if (session.user.role === 'instructor') redirect('/admin/courses');
  if (session.user.role !== 'admin') redirect('/learning');

  const smtp = getValidatedSmtpConfig();

  return (
    <AdminPageShell
      eyebrow="Communication • Admissions"
      title="Contact Enquiries"
      description="Website Contact Us submissions routed via /api/contact and Gmail SMTP."
    >
      <div className="rounded-2xl bg-white border border-[#E3ECEA] p-6 shadow-2xs space-y-2">
        <div className="text-xs font-mono uppercase text-[#176B68] font-bold">
          Live Admissions Inbox Routing
        </div>
        <p className="text-sm text-[#111817]">
          Website enquiries submitted at <code className="font-mono text-xs">/api/contact</code> are
          validated, rate-limited, and delivered via Gmail SMTP to{' '}
          <strong className="text-[#176B68]">{smtp?.user || 'configured SMTP_USER'}</strong> with
          visitor <code className="font-mono text-xs">Reply-To</code>.
        </p>
      </div>

      <PendingSchemaNotice
        moduleName="In-App Enquiries Inbox"
        reason="Website enquiries are currently delivered directly to the Gmail admissions inbox without database persistence. A contact_enquiries table is required to store, assign, and track enquiry status inside the Admin Panel."
        requiredTable="contact_enquiries (id, name, mobile, email, status, created_at)"
      />
    </AdminPageShell>
  );
}
