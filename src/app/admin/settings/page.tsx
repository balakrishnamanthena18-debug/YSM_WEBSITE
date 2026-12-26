import React from 'react';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth/session';
import { isPostgresConfigured } from '@/lib/db';
import { getAppBaseUrl, getValidatedSmtpConfig } from '@/lib/email/mailer';
import { getMfaPolicySettings } from '@/lib/auth/session-mfa-store';
import { AdminPageShell } from '@/components/admin/AdminPageShell';
import { AdminMfaSettingsClient } from '@/components/admin/AdminMfaSettingsClient';

export const dynamic = 'force-dynamic';

export default async function AdminSettingsPage() {
  const session = await getSession();
  if (!session) redirect('/login');
  if (session.user.role === 'instructor') redirect('/admin/courses');
  if (session.user.role !== 'admin') redirect('/learning');

  const pgReady = isPostgresConfigured();
  const smtp = getValidatedSmtpConfig();
  const mfaSettings = await getMfaPolicySettings();
  const appUrl = getAppBaseUrl();
  const sessionSecretValid = (process.env.SESSION_SECRET?.trim().length || 0) >= 32;
  const demoLoginEnabled = process.env.ENABLE_DEMO_LOGIN === 'true';
  const razorpayKeyPrefix = (process.env.RAZORPAY_KEY_ID || '').startsWith('rzp_live_')
    ? 'LIVE'
    : 'TEST';

  const items = [
    {
      label: 'PostgreSQL Database',
      value: pgReady ? 'Connected (Strict TLS + Pooler)' : 'Not Configured',
      ok: pgReady,
    },
    {
      label: 'Session Signing Secret',
      value: sessionSecretValid ? 'Configured (>= 32 chars)' : 'Fallback / Short',
      ok: sessionSecretValid,
    },
    {
      label: 'Demo Login Flag',
      value: demoLoginEnabled ? 'Enabled (Dev Only)' : 'Disabled (Production Safe)',
      ok: !demoLoginEnabled,
    },
    {
      label: 'Razorpay Gateway Mode',
      value: `${razorpayKeyPrefix} MODE`,
      ok: true,
    },
    {
      label: 'Gmail SMTP Transport',
      value: smtp ? `${smtp.host}:${smtp.port} (STARTTLS)` : 'Not Configured',
      ok: Boolean(smtp),
    },
    {
      label: 'Trusted APP_URL',
      value: appUrl || 'Not Configured',
      ok: Boolean(appUrl),
    },
  ];

  return (
    <AdminPageShell
      eyebrow="Reports & Configuration • Environment"
      title="System Settings"
      description="Read-only runtime security and integration posture (secrets are never exposed)."
    >
      <div className="space-y-6">
        <AdminMfaSettingsClient
          initialSettings={mfaSettings}
          smtpConfigured={Boolean(smtp)}
        />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {items.map((item) => (
            <div
              key={item.label}
              className="rounded-2xl bg-white border border-[#E3ECEA] p-5 shadow-2xs flex items-center justify-between gap-4"
            >
              <div>
                <div className="text-xs font-mono uppercase text-[#586765]">{item.label}</div>
                <div className="text-sm font-bold text-[#111817] mt-1">{item.value}</div>
              </div>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold shrink-0 ${
                  item.ok
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-amber-50 text-amber-800 border border-amber-200'
                }`}
              >
                {item.ok ? 'Verified' : 'Attention'}
              </span>
            </div>
          ))}
        </div>
      </div>
    </AdminPageShell>
  );
}
