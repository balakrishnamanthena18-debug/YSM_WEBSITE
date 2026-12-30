'use client';

import React, { useActionState } from 'react';
import Link from 'next/link';
import { AuthShell } from '@/components/auth/AuthShell';
import { activateStudentAccountPageAction } from '@/app/actions/auth';

interface ActivateAccountClientProps {
  token: string;
  valid: boolean;
  reason?: 'INVALID' | 'EXPIRED' | 'USED';
  email?: string;
  name?: string;
}

export function ActivateAccountClient({
  token,
  valid,
  reason,
  email,
  name,
}: ActivateAccountClientProps) {
  const [state, formAction, isPending] = useActionState(
    activateStudentAccountPageAction,
    null
  );

  if (!valid) {
    const message =
      reason === 'USED'
        ? 'This activation link has already been used. Please sign in with your password.'
        : reason === 'EXPIRED'
        ? 'This activation link has expired (links are valid for 24 hours). Please ask your administrator to resend your confirmation email.'
        : 'This activation link is invalid or incomplete.';

    return (
      <AuthShell
        badge="Account Activation"
        title="Activation unavailable"
        subtitle="Please check your invitation link or return to sign in."
      >
        <div className="text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center mx-auto font-bold text-lg">
            !
          </div>
          <p className="text-sm text-[#4C6670] leading-relaxed">{message}</p>
          <div className="pt-2">
            <Link
              href="/login"
              className="inline-flex items-center justify-center w-full h-11 px-5 rounded-xl bg-[#094860] text-white text-sm font-semibold hover:bg-[#073649] transition-colors"
            >
              Go to Sign In
            </Link>
          </div>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      badge="Account Activation"
      title="Set your student password"
      subtitle={`Welcome${name ? `, ${name}` : ''}. Confirming ${email || 'your account'} — choose a strong password to activate access.`}
    >
      <div className="space-y-4">
        {state?.error && (
          <div
            role="alert"
            className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-700"
          >
            {state.error}
          </div>
        )}

        <form action={formAction} className="space-y-4">
          <input type="hidden" name="token" value={token} />

          <div>
            <label htmlFor="act-password" className="block text-xs font-semibold text-[#082734] mb-1.5">
              New Password *
            </label>
            <input
              id="act-password"
              name="password"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              placeholder="Minimum 8 characters"
              className="w-full h-11 px-3.5 rounded-xl border border-[#D7E7ED] bg-white text-sm text-[#082734] placeholder:text-[#647E87] focus:outline-hidden focus:ring-2 focus:ring-[#0EA5B7]/30 focus:border-[#094860] transition-colors"
            />
          </div>

          <div>
            <label htmlFor="act-confirm" className="block text-xs font-semibold text-[#082734] mb-1.5">
              Confirm Password *
            </label>
            <input
              id="act-confirm"
              name="confirmPassword"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              placeholder="Re-enter your password"
              className="w-full h-11 px-3.5 rounded-xl border border-[#D7E7ED] bg-white text-sm text-[#082734] placeholder:text-[#647E87] focus:outline-hidden focus:ring-2 focus:ring-[#0EA5B7]/30 focus:border-[#094860] transition-colors"
            />
          </div>

          <button
            type="submit"
            disabled={isPending}
            className="w-full h-11 rounded-xl bg-[#094860] hover:bg-[#073649] text-white text-sm font-semibold transition-colors disabled:opacity-60 cursor-pointer"
          >
            {isPending ? 'Activating Account...' : 'Activate Account & Continue'}
          </button>
        </form>

        <div className="pt-4 border-t border-[#D7E7ED] text-center text-xs text-[#4C6670]">
          Already activated?{' '}
          <Link href="/login" className="font-semibold text-[#094860] hover:underline">
            Return to sign in
          </Link>
        </div>
      </div>
    </AuthShell>
  );
}
