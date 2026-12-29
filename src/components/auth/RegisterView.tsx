'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { registerAction, sendMfaEmailOtpAction } from '@/app/actions/auth';
import { AuthShell } from '@/components/auth/AuthShell';
import { MfaEnrollmentPanel } from '@/components/auth/MfaEnrollmentPanel';
import { EmailOtpVerifyPanel } from '@/components/auth/EmailOtpVerifyPanel';

export function RegisterView({ redirectTo }: { redirectTo?: string }) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [mfaSetup, setMfaSetup] = useState<{ otpAuthUri: string; manualKey: string } | null>(null);
  const [mfaStep, setMfaStep] = useState<'form' | 'choose' | 'totp' | 'email_otp'>('form');
  const [availableMethods, setAvailableMethods] = useState<Array<'totp' | 'email_otp'>>([]);
  const [emailOtpSent, setEmailOtpSent] = useState(false);
  const [emailOtpCooldown, setEmailOtpCooldown] = useState<number | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const checks = useMemo(
    () => ({
      length: password.length >= 6,
      upper: /[A-Z]/.test(password),
      lower: /[a-z]/.test(password),
      number: /\d/.test(password),
    }),
    [password]
  );

  const strengthScore =
    (checks.length ? 1 : 0) +
    (checks.upper ? 1 : 0) +
    (checks.lower ? 1 : 0) +
    (checks.number ? 1 : 0);

  const strengthLabel =
    strengthScore <= 1 ? 'Weak' : strengthScore <= 3 ? 'Fair' : 'Strong';
  const strengthColor =
    strengthScore <= 1
      ? 'bg-red-500'
      : strengthScore <= 3
      ? 'bg-amber-500'
      : 'bg-[#176B68]';

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (loading) return;
    setError(null);

    if (password.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    const formData = new FormData();
    formData.append('name', name.trim());
    formData.append('email', email.trim());
    formData.append('phone', phone.trim());
    formData.append('password', password);
    if (redirectTo) formData.append('redirectTo', redirectTo);

    try {
      const res = await registerAction(null, formData);
      if (res.success && res.redirectTo) {
        router.push(res.redirectTo);
        router.refresh();
      } else if (res.mfaRequired) {
        const methods = res.availableMethods || ['totp'];
        setAvailableMethods(methods);
        setEmailOtpSent(Boolean(res.emailOtpSent));
        setEmailOtpCooldown(typeof res.cooldownSeconds === 'number' ? res.cooldownSeconds : undefined);
        if (res.otpAuthUri) {
          setMfaSetup({ otpAuthUri: res.otpAuthUri, manualKey: res.manualKey || '' });
        }
        if (methods.length > 1) {
          setMfaStep('choose');
        } else if (methods[0] === 'email_otp') {
          setMfaStep('email_otp');
        } else {
          setMfaStep('totp');
        }
      } else {
        setError(res.error || 'Failed to create student account.');
      }
    } catch {
      setError('An unexpected error occurred. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const shellMeta =
    mfaStep === 'form'
      ? {
          badge: 'New Student Registration',
          title: 'Create your student account',
          subtitle: 'Start learning with structured programs, cloud labs, and verified certificates.',
        }
      : {
          badge: 'Two-Factor Verification',
          title: 'Verify your account',
          subtitle: 'Complete two-factor verification to activate your learning session.',
        };

  return (
    <AuthShell badge={shellMeta.badge} title={shellMeta.title} subtitle={shellMeta.subtitle}>
      {error && mfaStep !== 'email_otp' && (
        <div
          role="alert"
          className="mb-5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2.5"
        >
          <svg className="w-4 h-4 shrink-0 mt-0.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="8" x2="12" y2="12" />
            <line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
          <span>{error}</span>
        </div>
      )}

      {mfaStep === 'choose' ? (
        <div className="space-y-3">
          <p className="text-xs text-[#586765] leading-relaxed">
            Your account has been created. Choose a two-factor verification method to continue:
          </p>
          {availableMethods.includes('email_otp') && (
            <button
              type="button"
              disabled={loading}
              onClick={async () => {
                setError(null);
                setLoading(true);
                try {
                  const res = await sendMfaEmailOtpAction();
                  if (res.emailOtpSent) {
                    setEmailOtpSent(true);
                    setEmailOtpCooldown(60);
                    setMfaStep('email_otp');
                  } else if (typeof res.cooldownSeconds === 'number' && res.cooldownSeconds > 0) {
                    setEmailOtpSent(true);
                    setEmailOtpCooldown(res.cooldownSeconds);
                    setMfaStep('email_otp');
                  } else {
                    setError(res.error || 'Unable to send email code.');
                  }
                } finally {
                  setLoading(false);
                }
              }}
              className="w-full h-11 px-4 rounded-xl font-semibold text-sm bg-[#176B68] text-white hover:bg-[#104E4D] transition-colors cursor-pointer"
            >
              {loading ? 'Sending Email Code...' : 'Verify using Email OTP'}
            </button>
          )}
          {availableMethods.includes('totp') && mfaSetup && (
            <button
              type="button"
              onClick={() => {
                setError(null);
                setMfaStep('totp');
              }}
              className="w-full h-11 px-4 rounded-xl font-semibold text-sm border border-[#DCE6E4] bg-[#F8FAFA] hover:bg-[#EBF7F5] text-[#102B46] transition-colors cursor-pointer"
            >
              Set up &amp; Verify Authenticator App
            </button>
          )}
        </div>
      ) : mfaStep === 'email_otp' ? (
        <EmailOtpVerifyPanel
          initialSent={emailOtpSent}
          initialCooldownSeconds={emailOtpCooldown}
          redirectTo={redirectTo}
          onError={setError}
          onBack={
            availableMethods.length > 1
              ? () => {
                  setError(null);
                  setMfaStep('choose');
                }
              : undefined
          }
        />
      ) : mfaStep === 'totp' && mfaSetup ? (
        <MfaEnrollmentPanel
          otpAuthUri={mfaSetup.otpAuthUri}
          manualKey={mfaSetup.manualKey}
          redirectTo={redirectTo}
          onError={setError}
        />
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="name" className="block text-[11px] font-bold uppercase tracking-wider text-[#586765] mb-1.5">
              Full Name
            </label>
            <input
              id="name"
              name="name"
              type="text"
              required
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Priyanka Sharma"
              className="w-full h-11 px-3.5 rounded-xl border border-[#DCE6E4] bg-white hover:border-[#B6CBC7] text-sm text-[#102B46] placeholder:text-[#98A6A3] focus:outline-hidden focus:ring-2 focus:ring-[#16B6B8]"
            />
          </div>

          <div>
            <label htmlFor="email" className="block text-[11px] font-bold uppercase tracking-wider text-[#586765] mb-1.5">
              Email Address
            </label>
            <input
              id="email"
              name="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              className="w-full h-11 px-3.5 rounded-xl border border-[#DCE6E4] bg-white hover:border-[#B6CBC7] text-sm text-[#102B46] placeholder:text-[#98A6A3] focus:outline-hidden focus:ring-2 focus:ring-[#16B6B8]"
            />
          </div>

          <div>
            <label htmlFor="phone" className="block text-[11px] font-bold uppercase tracking-wider text-[#586765] mb-1.5">
              Mobile Number <span className="font-normal normal-case text-[#7E8E8B]">(optional)</span>
            </label>
            <input
              id="phone"
              name="phone"
              type="tel"
              autoComplete="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+91 98765 43210"
              className="w-full h-11 px-3.5 rounded-xl border border-[#DCE6E4] bg-white hover:border-[#B6CBC7] text-sm text-[#102B46] placeholder:text-[#98A6A3] focus:outline-hidden focus:ring-2 focus:ring-[#16B6B8]"
            />
          </div>

          <div>
            <label htmlFor="password" className="block text-[11px] font-bold uppercase tracking-wider text-[#586765] mb-1.5">
              Create Password
            </label>
            <div className="relative">
              <input
                id="password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                required
                minLength={6}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Create a strong password"
                className="w-full h-11 pl-3.5 pr-12 rounded-xl border border-[#DCE6E4] bg-white hover:border-[#B6CBC7] text-sm text-[#102B46] placeholder:text-[#98A6A3] focus:outline-hidden focus:ring-2 focus:ring-[#16B6B8]"
              />
              <button
                type="button"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 px-1.5 py-1 rounded-lg text-[11px] font-semibold text-[#6A7876] hover:text-[#102B46] hover:bg-[#F1F5F4] cursor-pointer"
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>

            {password.length > 0 && (
              <div className="mt-2 space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#586765]">Password strength</span>
                  <span className="font-semibold text-[#102B46]">{strengthLabel}</span>
                </div>
                <div className="h-1.5 w-full bg-[#E3ECEA] rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all duration-200 ${strengthColor}`}
                    style={{ width: `${(strengthScore / 4) * 100}%` }}
                  />
                </div>
                <ul className="grid grid-cols-2 gap-x-2 gap-y-1 pt-0.5 text-[11px]">
                  <li className={checks.length ? 'text-[#176B68] font-medium' : 'text-[#7E8E8B]'}>
                    {checks.length ? '✓' : '•'} 6+ characters
                  </li>
                  <li className={checks.upper ? 'text-[#176B68] font-medium' : 'text-[#7E8E8B]'}>
                    {checks.upper ? '✓' : '•'} Uppercase letter
                  </li>
                  <li className={checks.lower ? 'text-[#176B68] font-medium' : 'text-[#7E8E8B]'}>
                    {checks.lower ? '✓' : '•'} Lowercase letter
                  </li>
                  <li className={checks.number ? 'text-[#176B68] font-medium' : 'text-[#7E8E8B]'}>
                    {checks.number ? '✓' : '•'} Number
                  </li>
                </ul>
              </div>
            )}
          </div>

          <div>
            <label htmlFor="confirmPassword" className="block text-[11px] font-bold uppercase tracking-wider text-[#586765] mb-1.5">
              Confirm Password
            </label>
            <div className="relative">
              <input
                id="confirmPassword"
                name="confirmPassword"
                type={showConfirmPassword ? 'text' : 'password'}
                required
                minLength={6}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter your password"
                className={`w-full h-11 pl-3.5 pr-12 rounded-xl border text-sm text-[#102B46] placeholder:text-[#98A6A3] focus:outline-hidden focus:ring-2 focus:ring-[#16B6B8] ${
                  confirmPassword && confirmPassword !== password
                    ? 'border-red-300 bg-red-50/40'
                    : 'border-[#DCE6E4] bg-white hover:border-[#B6CBC7]'
                }`}
              />
              <button
                type="button"
                aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                onClick={() => setShowConfirmPassword((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 px-1.5 py-1 rounded-lg text-[11px] font-semibold text-[#6A7876] hover:text-[#102B46] hover:bg-[#F1F5F4] cursor-pointer"
              >
                {showConfirmPassword ? 'Hide' : 'Show'}
              </button>
            </div>
            {confirmPassword && confirmPassword !== password && (
              <p className="mt-1 text-[11px] text-red-600 font-medium">
                Passwords do not match.
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={loading || (Boolean(confirmPassword) && confirmPassword !== password)}
            className="w-full h-11 flex items-center justify-center gap-2 px-4 rounded-xl font-semibold text-sm bg-[#176B68] text-white hover:bg-[#104E4D] transition-colors shadow-xs disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
          >
            {loading ? (
              <>
                <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" aria-hidden="true" />
                Creating Account...
              </>
            ) : (
              'Create Student Account'
            )}
          </button>
        </form>
      )}

      <div className="mt-6 pt-5 border-t border-[#EDF2F1] text-center text-xs text-[#586765]">
        Already have an account?{' '}
        <Link
          href={
            redirectTo && redirectTo.startsWith('/') && !redirectTo.startsWith('//')
              ? `/login?redirectTo=${encodeURIComponent(redirectTo)}`
              : '/login'
          }
          className="font-semibold text-[#176B68] hover:text-[#104E4D] hover:underline"
        >
          Sign In
        </Link>
      </div>
    </AuthShell>
  );
}
