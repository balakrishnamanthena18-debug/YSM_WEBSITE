import React from 'react';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth/session';
import { getValidatedSmtpConfig } from '@/lib/email/mailer';
import { getAdminNotifications } from '@/lib/notifications/admin-notifications';
import { AdminPageShell } from '@/components/admin/AdminPageShell';
import { AdminNotificationsClient } from '@/components/admin/AdminNotificationsClient';

export const dynamic = 'force-dynamic';

const ACTIVE_EMAIL_TEMPLATES = [
  { category: 'password_reset', purpose: '6-digit OTP password recovery verification' },
  { category: 'welcome', purpose: 'New student account welcome email' },
  { category: 'enrollment_confirmation', purpose: 'Course access activation confirmation' },
  { category: 'payment_confirmation', purpose: 'Razorpay payment receipt & course unlock' },
  { category: 'payment_failure', purpose: 'Incomplete payment notice & retry link' },
  { category: 'website_enquiry', purpose: 'Website Contact Us admissions enquiry alert' },
];

export default async function AdminNotificationsPage() {
  const session = await getSession();
  if (!session) redirect('/login');
  if (session.user.role === 'instructor') redirect('/admin/courses');
  if (session.user.role !== 'admin') redirect('/learning');

  const [smtp, notifData] = await Promise.all([
    Promise.resolve(getValidatedSmtpConfig()),
    getAdminNotifications(50),
  ]);

  return (
    <AdminPageShell
      eyebrow="Communication • Lifecycle Alerts & Mailer"
      title="Notifications & Email Alerts"
      description="Real-time registration, payment failure, verification, and support notifications plus Gmail SMTP status."
    >
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-2xl bg-white border border-[#E3ECEA] p-5 shadow-2xs">
          <div className="text-[11px] font-mono uppercase text-[#586765]">SMTP Status</div>
          <div className="text-lg font-bold text-[#111817] mt-1">
            {smtp ? 'Configured (STARTTLS)' : 'Not Configured'}
          </div>
          <div className="text-xs text-[#586765] mt-1">
            {smtp ? `${smtp.host}:${smtp.port}` : 'Check SMTP environment variables'}
          </div>
        </div>
        <div className="rounded-2xl bg-white border border-[#E3ECEA] p-5 shadow-2xs">
          <div className="text-[11px] font-mono uppercase text-[#586765]">Sender Account</div>
          <div className="text-sm font-bold text-[#176B68] mt-1 truncate">
            {smtp?.user || 'Not set'}
          </div>
          <div className="text-xs text-[#586765] mt-1">TLS Verification Enforced</div>
        </div>
        <div className="rounded-2xl bg-white border border-[#E3ECEA] p-5 shadow-2xs">
          <div className="text-[11px] font-mono uppercase text-[#586765]">Active Templates</div>
          <div className="text-lg font-bold text-[#111817] mt-1">
            {ACTIVE_EMAIL_TEMPLATES.length} Categories
          </div>
          <div className="text-xs text-[#586765] mt-1">YSM Brand Identity + CID Logo</div>
        </div>
      </div>

      <div className="rounded-2xl bg-white border border-[#E3ECEA] shadow-2xs overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[#E3ECEA] bg-[#F8FAFA] text-[11px] font-mono uppercase tracking-wider text-[#586765]">
              <th className="py-3 px-4">Template Category</th>
              <th className="py-3 px-4">Trigger Purpose</th>
              <th className="py-3 px-4">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E3ECEA] text-sm">
            {ACTIVE_EMAIL_TEMPLATES.map((t) => (
              <tr key={t.category}>
                <td className="py-3 px-4 font-mono text-xs font-bold text-[#176B68]">
                  {t.category}
                </td>
                <td className="py-3 px-4 text-xs text-[#586765]">{t.purpose}</td>
                <td className="py-3 px-4">
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    Active
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <AdminNotificationsClient
        initialItems={notifData.items}
        unreadCount={notifData.unreadCount}
        migrationPending={notifData.migrationPending}
      />
    </AdminPageShell>
  );
}
