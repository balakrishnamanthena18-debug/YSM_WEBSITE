'use client';

import React, { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { updateMfaPolicyAction } from '@/app/actions/admin-settings';
import type {
  MfaMethodSelectionMode,
  MfaPolicySettings,
} from '@/lib/auth/session-mfa-store';

export function AdminMfaSettingsClient({
  initialSettings,
  smtpConfigured,
}: {
  initialSettings: MfaPolicySettings;
  smtpConfigured: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [mandatoryForStudents, setMandatoryForStudents] = useState(
    initialSettings.mandatoryForStudents
  );
  const [allowTotp, setAllowTotp] = useState(initialSettings.allowTotp);
  const [allowEmailOtp, setAllowEmailOtp] = useState(initialSettings.allowEmailOtp);
  const [selectionMode, setSelectionMode] = useState<MfaMethodSelectionMode>(
    initialSettings.selectionMode
  );
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await updateMfaPolicyAction({
        mandatoryForStudents,
        allowTotp,
        allowEmailOtp,
        selectionMode,
      });
      if (res.success) {
        setFeedback({ type: 'ok', text: 'Student MFA policy updated successfully.' });
        router.refresh();
      } else {
        setFeedback({ type: 'err', text: res.error || 'Failed to save MFA policy.' });
      }
    });
  };

  return (
    <section className="rounded-2xl bg-white border border-[#E3ECEA] p-6 shadow-2xs space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#176B68]">
            Student Authentication Policy
          </span>
          <h2 className="text-lg font-bold text-[#111817] mt-0.5">
            Dual MFA Settings (Authenticator App &amp; Email OTP)
          </h2>
          <p className="text-xs text-[#586765] mt-1">
            Configure student two-factor verification methods. Disabling a method preserves existing TOTP enrollments and recovery codes.
          </p>
        </div>
        <span
          className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
            initialSettings.schemaReady
              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
              : 'bg-amber-50 text-amber-800 border border-amber-200'
          }`}
        >
          {initialSettings.schemaReady ? 'Database Synced' : 'Migration Pending'}
        </span>
      </div>

      {!initialSettings.schemaReady && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
          Pending migration: Apply <code>20261226000001_dual_mfa_settings_and_email_otp.sql</code> to persist changes.
        </div>
      )}

      {feedback && (
        <div
          className={`p-3 rounded-xl text-xs border ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <label className="flex items-start gap-3 p-4 rounded-xl border border-[#E3ECEA] bg-[#F8FAFA] cursor-pointer">
            <input
              type="checkbox"
              checked={mandatoryForStudents}
              onChange={(e) => setMandatoryForStudents(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[#176B68]"
            />
            <div>
              <div className="text-xs font-bold text-[#111817]">
                Mandatory Student MFA
              </div>
              <p className="text-[11px] text-[#586765] mt-0.5">
                Require MFA for all student accounts (admin &amp; instructor MFA stays optional).
              </p>
            </div>
          </label>

          <label className="flex items-start gap-3 p-4 rounded-xl border border-[#E3ECEA] bg-[#F8FAFA] cursor-pointer">
            <input
              type="checkbox"
              checked={allowTotp}
              onChange={(e) => setAllowTotp(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[#176B68]"
            />
            <div>
              <div className="text-xs font-bold text-[#111817]">
                Authenticator App (TOTP)
              </div>
              <p className="text-[11px] text-[#586765] mt-0.5">
                Google / Microsoft Authenticator with QR enrollment &amp; 8 recovery codes.
              </p>
            </div>
          </label>

          <label className="flex items-start gap-3 p-4 rounded-xl border border-[#E3ECEA] bg-[#F8FAFA] cursor-pointer">
            <input
              type="checkbox"
              checked={allowEmailOtp}
              onChange={(e) => setAllowEmailOtp(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[#176B68]"
            />
            <div>
              <div className="text-xs font-bold text-[#111817]">
                Email OTP (Gmail SMTP)
              </div>
              <p className="text-[11px] text-[#586765] mt-0.5">
                6-digit single-use email code (5-min expiry). SMTP:{' '}
                <strong className={smtpConfigured ? 'text-emerald-700' : 'text-amber-700'}>
                  {smtpConfigured ? 'Ready' : 'Not Configured'}
                </strong>
              </p>
            </div>
          </label>
        </div>

        <div className="p-4 rounded-xl border border-[#E3ECEA] bg-[#F8FAFA] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <label
              htmlFor="mfa-selection-mode"
              className="block text-xs font-bold text-[#111817]"
            >
              Student Method Selection Policy
            </label>
            <p className="text-[11px] text-[#586765] mt-0.5">
              Choose whether students can pick between enabled methods or must use a specific method.
            </p>
          </div>
          <select
            id="mfa-selection-mode"
            value={selectionMode}
            onChange={(e) => setSelectionMode(e.target.value as MfaMethodSelectionMode)}
            className="px-3 py-2 rounded-lg border border-[#E3ECEA] bg-white text-xs font-semibold text-[#111817] focus:outline-hidden focus:ring-2 focus:ring-[#16B6B8]"
          >
            <option value="STUDENT_CHOICE">Allow Student to Choose Enabled Method</option>
            <option value="TOTP_ONLY">Require Authenticator App (TOTP) Only</option>
            <option value="EMAIL_OTP_ONLY">Require Email OTP Only</option>
          </select>
        </div>

        <div className="flex items-center justify-between pt-1">
          <span className="text-[11px] text-[#586765]">
            {initialSettings.updatedAt
              ? `Last updated: ${new Date(initialSettings.updatedAt).toLocaleString('en-IN')}`
              : 'Using default policy'}
          </span>
          <button
            type="submit"
            disabled={isPending || !initialSettings.schemaReady}
            className="px-5 py-2.5 rounded-xl bg-[#176B68] hover:bg-[#104E4D] text-white text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer"
          >
            {isPending ? 'Saving Policy...' : 'Save MFA Settings'}
          </button>
        </div>
      </form>
    </section>
  );
}
