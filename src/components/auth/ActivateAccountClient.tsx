'use client';

import React, { useActionState } from 'react';
import Link from 'next/link';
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
      <div className="bg-white rounded-2xl border border-[#E3ECEA] p-8 shadow-sm text-center space-y-4">
        <div className="w-12 h-12 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center mx-auto font-bold text-lg">
          !
        </div>
        <h1 className="text-xl font-bold text-[#111817]">Account Activation Unavailable</h1>
        <p className="text-sm text-[#586765] leading-relaxed">{message}</p>
        <div className="pt-2">
          <Link
            href="/login"
            className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-[#176B68] text-white text-sm font-semibold hover:bg-[#104E4D] transition-colors"
          >
            Go to Sign In
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-2xl border border-[#E3ECEA] p-8 shadow-sm space-y-5">
      <div>
        <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#176B68]">
          YSM INFOTECH &bull; ACCOUNT ACTIVATION
        </span>
        <h1 className="text-2xl font-bold text-[#111817] mt-1">
          Set Your Student Password
        </h1>
        <p className="text-sm text-[#586765] mt-1">
          Welcome{name ? `, ${name}` : ''}. Confirming <strong className="text-[#111817]">{email}</strong>.
          Choose a strong password to activate your account.
        </p>
      </div>

      {state?.error && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-700">
          {state.error}
        </div>
      )}

      <form action={formAction} className="space-y-4">
        <input type="hidden" name="token" value={token} />

        <div>
          <label htmlFor="act-password" className="block text-xs font-semibold text-[#111817] mb-1">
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
            className="w-full h-11 px-3.5 rounded-xl border border-[#E3ECEA] text-sm focus:outline-none focus:border-[#176B68]"
          />
        </div>

        <div>
          <label htmlFor="act-confirm" className="block text-xs font-semibold text-[#111817] mb-1">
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
            className="w-full h-11 px-3.5 rounded-xl border border-[#E3ECEA] text-sm focus:outline-none focus:border-[#176B68]"
          />
        </div>

        <button
          type="submit"
          disabled={isPending}
          className="w-full h-11 rounded-xl bg-[#176B68] hover:bg-[#104E4D] text-white text-sm font-bold transition-colors disabled:opacity-60 cursor-pointer"
        >
          {isPending ? 'Activating Account...' : 'Activate Account & Continue'}
        </button>
      </form>
    </div>
  );
}
