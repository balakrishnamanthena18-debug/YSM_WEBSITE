'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  confirmMfaEnrollmentAction,
  demoLoginAction,
  loginAction,
  sendMfaEmailOtpAction,
  verifyMfaLoginAction,
  verifyMfaRecoveryAction,
} from '@/app/actions/auth';
import { AuthShell } from '@/components/auth/AuthShell';
import { EmailOtpVerifyPanel } from '@/components/auth/EmailOtpVerifyPanel';
import { RecoveryCodesSuccessCard } from '@/components/auth/RecoveryCodesSuccessCard';
import { buildQrMatrix } from '@/lib/certificates/qr-svg';

interface LoginViewProps {
  resetSuccess?: boolean;
  activatedSuccess?: boolean;
  sessionReplaced?: boolean;
  redirectTo?: string;
}

type MfaStep =
  | 'password'
  | 'choose_method'
  | 'verify_otp'
  | 'verify_email_otp'
  | 'verify_recovery'
  | 'enroll_totp'
  | 'show_recovery_codes';

const REMEMBER_EMAIL_KEY = 'ysm_remembered_email';
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function LoginView({
  resetSuccess = false,
  activatedSuccess = false,
  sessionReplaced = false,
  redirectTo,
}: LoginViewProps) {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberEmail, setRememberEmail] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [step, setStep] = useState<MfaStep>('password');
  const [availableMethods, setAvailableMethods] = useState<Array<'totp' | 'email_otp'>>([]);
  const [totpEnrolled, setTotpEnrolled] = useState(false);
  const [emailOtpSent, setEmailOtpSent] = useState(false);
  const [emailOtpCooldown, setEmailOtpCooldown] = useState<number | undefined>(undefined);
  const [enrollUri, setEnrollUri] = useState('');
  const [enrollManualKey, setEnrollManualKey] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [pendingRedirect, setPendingRedirect] = useState('/learning');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const qrMatrix = useMemo(() => (enrollUri ? buildQrMatrix(enrollUri) : null), [enrollUri]);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(REMEMBER_EMAIL_KEY);
      if (saved && EMAIL_REGEX.test(saved)) {
        setEmail(saved);
        setRememberEmail(true);
      }
    } catch {
      // Ignore storage errors in restricted browsing contexts
    }
  }, []);

  const validateEmailField = (value: string): boolean => {
    const clean = value.trim();
    if (!clean) {
      setEmailError('Please enter your email address.');
      return false;
    }
    if (!EMAIL_REGEX.test(clean)) {
      setEmailError('Please enter a valid email address.');
      return false;
    }
    setEmailError(null);
    return true;
  };

  const handleCapsLockEvent = (e: React.KeyboardEvent<HTMLInputElement>) => {
    setCapsLockOn(e.getModifierState('CapsLock'));
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (loading) return;
    setError(null);
    if (!validateEmailField(email)) return;

    setLoading(true);
    try {
      if (rememberEmail) {
        window.localStorage.setItem(REMEMBER_EMAIL_KEY, email.trim().toLowerCase());
      } else {
        window.localStorage.removeItem(REMEMBER_EMAIL_KEY);
      }
    } catch {
      // Non-blocking
    }

    const formData = new FormData();
    formData.append('email', email.trim());
    formData.append('password', password);
    if (redirectTo) formData.append('redirectTo', redirectTo);

    try {
      const res = await loginAction(null, formData);
      if (res.success && res.redirectTo) {
        router.push(res.redirectTo);
        router.refresh();
      } else if (res.mfaRequired) {
        const methods = res.availableMethods || ['totp'];
        setAvailableMethods(methods);
        setTotpEnrolled(Boolean(res.totpEnrolled));
        setEmailOtpSent(Boolean(res.emailOtpSent));
        setEmailOtpCooldown(typeof res.cooldownSeconds === 'number' ? res.cooldownSeconds : undefined);
        if (res.otpAuthUri) {
          setEnrollUri(res.otpAuthUri);
          setEnrollManualKey(res.manualKey || '');
        }
        if (methods.length > 1) {
          setStep('choose_method');
        } else if (methods[0] === 'email_otp') {
          setStep('verify_email_otp');
        } else if (res.mfaSetupRequired && res.otpAuthUri) {
          setStep('enroll_totp');
        } else {
          setStep('verify_otp');
        }
      } else {
        setError(res.error || 'Failed to sign in. Please verify your credentials.');
      }
    } catch {
      setError('An unexpected error occurred. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleMfaVerifySubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (loading || otpCode.length !== 6) return;
    setError(null);
    setLoading(true);
    const formData = new FormData();
    formData.append('otpCode', otpCode);
    if (redirectTo) formData.append('redirectTo', redirectTo);

    try {
      const res = await verifyMfaLoginAction(null, formData);
      if (res.success && res.redirectTo) {
        router.push(res.redirectTo);
        router.refresh();
      } else {
        setError(res.error || 'Invalid authenticator code.');
      }
    } catch {
      setError('An unexpected error occurred. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleMfaEnrollSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (loading || otpCode.length !== 6) return;
    setError(null);
    setLoading(true);
    const formData = new FormData();
    formData.append('otpCode', otpCode);
    if (redirectTo) formData.append('redirectTo', redirectTo);

    try {
      const res = await confirmMfaEnrollmentAction(null, formData);
      if (res.success && res.recoveryCodes && res.redirectTo) {
        setRecoveryCodes(res.recoveryCodes);
        setPendingRedirect(res.redirectTo);
        setStep('show_recovery_codes');
      } else if (res.success && res.redirectTo) {
        router.push(res.redirectTo);
        router.refresh();
      } else {
        setError(res.error || 'Unable to verify authenticator setup.');
      }
    } catch {
      setError('An unexpected error occurred. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleRecoverySubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (loading || !recoveryCode.trim()) return;
    setError(null);
    setLoading(true);
    const formData = new FormData();
    formData.append('recoveryCode', recoveryCode);
    if (redirectTo) formData.append('redirectTo', redirectTo);

    try {
      const res = await verifyMfaRecoveryAction(null, formData);
      if (res.success && res.redirectTo) {
        router.push(res.redirectTo);
        router.refresh();
      } else {
        setError(res.error || 'Invalid recovery code.');
      }
    } catch {
      setError('An unexpected error occurred. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const isDemoLoginAllowed =
    process.env.NODE_ENV !== 'production' &&
    process.env.NEXT_PUBLIC_ENABLE_DEMO_LOGIN === 'true';

  const handleDemoLogin = async (role: 'student' | 'instructor' | 'admin') => {
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      await demoLoginAction(role);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo login is not allowed in this environment.');
      setLoading(false);
    }
  };

  const shellMeta =
    step === 'password'
      ? {
          badge: 'YSM Learning Portal',
          title: 'Sign in to your account',
          subtitle: 'Access your enrolled courses, interactive labs, and verified certificates.',
        }
      : step === 'verify_email_otp'
      ? {
          badge: 'Two-Factor Verification',
          title: 'Verify your email code',
          subtitle: 'Enter the 6-digit verification code sent to your registered email.',
        }
      : step === 'enroll_totp' || step === 'show_recovery_codes'
      ? {
          badge: 'Security Setup',
          title: step === 'enroll_totp' ? 'Set up authenticator app' : 'Save recovery codes',
          subtitle: 'Protect your YSM Infotech account with two-factor authentication.',
        }
      : {
          badge: 'Two-Factor Verification',
          title: 'Confirm your identity',
          subtitle: 'Complete verification to securely access your learning workspace.',
        };

  return (
    <AuthShell badge={shellMeta.badge} title={shellMeta.title} subtitle={shellMeta.subtitle}>
      {step === 'password' && activatedSuccess && (
        <div
          role="status"
          className="mb-5 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-start gap-2.5"
        >
          <svg className="w-4 h-4 shrink-0 text-emerald-600 mt-0.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
            <polyline points="22 4 12 14.01 9 11.01" />
          </svg>
          <span>Your account is now active. Sign in with your email and password.</span>
        </div>
      )}

      {step === 'password' && sessionReplaced && (
        <div
          role="status"
          className="mb-5 p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2.5"
        >
          <svg className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="8" x2="12" y2="12" />
            <line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
          <span>Your account was signed in on another device. Please log in again to continue learning.</span>
        </div>
      )}

      {step === 'password' && resetSuccess && (
        <div
          role="status"
          className="mb-5 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-start gap-2.5"
        >
          <svg className="w-4 h-4 shrink-0 text-emerald-600 mt-0.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
            <polyline points="22 4 12 14.01 9 11.01" />
          </svg>
          <span>Your password has been updated. Sign in with your new password.</span>
        </div>
      )}

      {error && step !== 'verify_email_otp' && (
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

      {step === 'password' && (
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div>
            <label
              htmlFor="email"
              className="block text-[11px] font-bold uppercase tracking-wider text-[#586765] mb-1.5"
            >
              Email Address
            </label>
            <div className="relative">
              <svg
                className="w-4 h-4 text-[#7E8E8B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <rect x="2" y="4" width="20" height="16" rx="2" />
                <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
              </svg>
              <input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                required
                aria-invalid={Boolean(emailError)}
                aria-describedby={emailError ? 'email-error' : undefined}
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (emailError) validateEmailField(e.target.value);
                }}
                onBlur={(e) => {
                  if (e.target.value.trim()) validateEmailField(e.target.value);
                }}
                placeholder="name@example.com"
                className={`w-full h-11 pl-10 pr-3.5 rounded-xl border text-sm text-[#102B46] placeholder:text-[#98A6A3] transition-all focus:outline-hidden focus:ring-2 focus:ring-[#16B6B8] ${
                  emailError
                    ? 'border-red-300 bg-red-50/40'
                    : 'border-[#DCE6E4] bg-white hover:border-[#B6CBC7]'
                }`}
              />
            </div>
            {emailError && (
              <p id="email-error" className="mt-1.5 text-[11px] text-red-600 font-medium">
                {emailError}
              </p>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="password"
                className="block text-[11px] font-bold uppercase tracking-wider text-[#586765]"
              >
                Password
              </label>
              <Link
                href="/forgot-password"
                className="text-xs font-semibold text-[#176B68] hover:text-[#104E4D] hover:underline"
              >
                Forgot Password?
              </Link>
            </div>
            <div className="relative">
              <svg
                className="w-4 h-4 text-[#7E8E8B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <rect x="3" y="11" width="18" height="11" rx="2" />
                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
              </svg>
              <input
                id="password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyDown={handleCapsLockEvent}
                onKeyUp={handleCapsLockEvent}
                onBlur={() => setCapsLockOn(false)}
                placeholder="Enter your password"
                className="w-full h-11 pl-10 pr-10 rounded-xl border border-[#DCE6E4] bg-white hover:border-[#B6CBC7] text-sm text-[#102B46] placeholder:text-[#98A6A3] transition-all focus:outline-hidden focus:ring-2 focus:ring-[#16B6B8]"
              />
              <button
                type="button"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-[#6A7876] hover:text-[#102B46] hover:bg-[#F1F5F4] transition-colors cursor-pointer"
              >
                {showPassword ? (
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                    <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                    <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                    <line x1="1" y1="1" x2="23" y2="23" />
                  </svg>
                ) : (
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                )}
              </button>
            </div>
            {capsLockOn && (
              <p className="mt-1.5 text-[11px] text-amber-700 font-medium flex items-center gap-1" role="status">
                <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M12 9v4m0 4h.01M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                </svg>
                Caps Lock is on.
              </p>
            )}
          </div>

          <label className="flex items-center gap-2 text-xs text-[#586765] select-none cursor-pointer pt-0.5">
            <input
              type="checkbox"
              checked={rememberEmail}
              onChange={(e) => setRememberEmail(e.target.checked)}
              className="w-4 h-4 rounded border-[#CBD6D4] text-[#176B68] focus:ring-[#16B6B8] accent-[#176B68]"
            />
            Remember my email on this device
          </label>

          <button
            type="submit"
            disabled={loading}
            className="w-full h-11 flex items-center justify-center gap-2 px-4 rounded-xl font-semibold text-sm bg-[#176B68] text-white hover:bg-[#104E4D] transition-colors shadow-xs disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
          >
            {loading ? (
              <>
                <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" aria-hidden="true" />
                Authenticating...
              </>
            ) : (
              'Sign In to Portal'
            )}
          </button>
        </form>
      )}

      {step === 'choose_method' && (
        <div className="space-y-3">
          <p className="text-xs text-[#586765] leading-relaxed">
            Choose a two-factor verification method to finish signing in:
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
                    setStep('verify_email_otp');
                  } else if (typeof res.cooldownSeconds === 'number' && res.cooldownSeconds > 0) {
                    // Keep cooldown strictly inside the Email OTP verification context
                    setEmailOtpSent(true);
                    setEmailOtpCooldown(res.cooldownSeconds);
                    setStep('verify_email_otp');
                  } else {
                    setError(res.error || 'Unable to send email code.');
                  }
                } finally {
                  setLoading(false);
                }
              }}
              className="w-full h-11 px-4 rounded-xl font-semibold text-sm bg-[#176B68] text-white hover:bg-[#104E4D] transition-colors disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
            >
              {loading ? 'Sending Email Code...' : 'Verify using Email OTP'}
            </button>
          )}
          {availableMethods.includes('totp') && (
            <button
              type="button"
              disabled={loading}
              onClick={() => {
                setError(null);
                setStep(totpEnrolled ? 'verify_otp' : 'enroll_totp');
              }}
              className="w-full h-11 px-4 rounded-xl font-semibold text-sm border border-[#DCE6E4] bg-[#F8FAFA] hover:bg-[#EBF7F5] text-[#102B46] transition-colors cursor-pointer"
            >
              {totpEnrolled ? 'Verify using Authenticator App' : 'Set up & Verify Authenticator App'}
            </button>
          )}
          <div className="text-center text-xs pt-2">
            <button
              type="button"
              onClick={() => {
                setError(null);
                setStep('password');
              }}
              className="text-[#586765] hover:text-[#102B46] hover:underline cursor-pointer"
            >
              Back to sign in
            </button>
          </div>
        </div>
      )}

      {step === 'verify_email_otp' && (
        <EmailOtpVerifyPanel
          initialSent={emailOtpSent}
          initialCooldownSeconds={emailOtpCooldown}
          redirectTo={redirectTo}
          onError={setError}
          onBack={() => {
            setError(null);
            setStep(availableMethods.length > 1 ? 'choose_method' : 'password');
          }}
          backLabel={availableMethods.length > 1 ? 'Choose another method' : 'Back to sign in'}
        />
      )}

      {step === 'verify_otp' && (
        <form onSubmit={handleMfaVerifySubmit} className="space-y-4">
          <p className="text-xs text-[#586765] leading-relaxed">
            Enter the 6-digit verification code from your authenticator app (Google Authenticator, Microsoft Authenticator, or compatible TOTP app).
          </p>
          <div>
            <label htmlFor="otpCode" className="block text-[11px] font-bold uppercase tracking-wider text-[#586765] mb-1.5">
              Authenticator Code
            </label>
            <input
              id="otpCode"
              name="otpCode"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              onPaste={(e) => {
                e.preventDefault();
                setOtpCode(e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6));
              }}
              placeholder="000000"
              className="w-full h-11 px-3.5 rounded-xl border border-[#DCE6E4] text-center font-mono text-lg font-bold tracking-[0.35em] text-[#102B46] focus:outline-hidden focus:ring-2 focus:ring-[#16B6B8]"
            />
          </div>
          <button
            type="submit"
            disabled={loading || otpCode.length !== 6}
            className="w-full h-11 px-4 rounded-xl font-semibold text-sm bg-[#176B68] text-white hover:bg-[#104E4D] transition-colors shadow-xs disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
          >
            {loading ? 'Verifying...' : 'Verify & Sign In'}
          </button>
          <div className="flex items-center justify-between text-xs pt-1">
            <button
              type="button"
              onClick={() => {
                setError(null);
                setStep('verify_recovery');
              }}
              className="text-[#176B68] font-semibold hover:underline cursor-pointer"
            >
              Use a recovery code
            </button>
            <button
              type="button"
              onClick={() => {
                setError(null);
                setOtpCode('');
                setStep('password');
              }}
              className="text-[#586765] hover:text-[#102B46] hover:underline cursor-pointer"
            >
              Back to sign in
            </button>
          </div>
        </form>
      )}

      {step === 'verify_recovery' && (
        <form onSubmit={handleRecoverySubmit} className="space-y-4">
          <p className="text-xs text-[#586765] leading-relaxed">
            Enter one of your single-use 8-character MFA recovery codes.
          </p>
          <div>
            <label htmlFor="recoveryCode" className="block text-[11px] font-bold uppercase tracking-wider text-[#586765] mb-1.5">
              Recovery Code
            </label>
            <input
              id="recoveryCode"
              name="recoveryCode"
              type="text"
              required
              value={recoveryCode}
              onChange={(e) => setRecoveryCode(e.target.value.toUpperCase())}
              placeholder="XXXX-XXXX"
              className="w-full h-11 px-3.5 rounded-xl border border-[#DCE6E4] text-center font-mono text-base tracking-widest text-[#102B46] focus:outline-hidden focus:ring-2 focus:ring-[#16B6B8]"
            />
          </div>
          <button
            type="submit"
            disabled={loading || !recoveryCode.trim()}
            className="w-full h-11 px-4 rounded-xl font-semibold text-sm bg-[#176B68] text-white hover:bg-[#104E4D] transition-colors shadow-xs disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
          >
            {loading ? 'Verifying...' : 'Verify Recovery Code'}
          </button>
          <div className="text-center text-xs pt-1">
            <button
              type="button"
              onClick={() => {
                setError(null);
                setStep('verify_otp');
              }}
              className="text-[#176B68] font-semibold hover:underline cursor-pointer"
            >
              Back to authenticator code
            </button>
          </div>
        </form>
      )}

      {step === 'enroll_totp' && (
        <form onSubmit={handleMfaEnrollSubmit} className="space-y-4">
          <p className="text-xs text-[#586765] leading-relaxed">
            Scan this QR code with Google Authenticator, Microsoft Authenticator, or any RFC 6238 authenticator app, then enter the 6-digit code to enable two-factor authentication.
          </p>
          {qrMatrix && (
            <div className="flex justify-center p-3 bg-[#F8FAFA] rounded-xl border border-[#DCE6E4]">
              <svg
                width={160}
                height={160}
                viewBox={`0 0 ${qrMatrix.length + 2} ${qrMatrix.length + 2}`}
                aria-label="Authenticator QR Code"
              >
                <rect width={qrMatrix.length + 2} height={qrMatrix.length + 2} fill="#FFFFFF" />
                {qrMatrix.map((row, r) =>
                  row.map((cell, c) =>
                    cell ? <rect key={`${r}-${c}`} x={c + 1} y={r + 1} width={1} height={1} fill="#102B46" /> : null
                  )
                )}
              </svg>
            </div>
          )}
          {enrollManualKey && (
            <div className="p-2.5 rounded-lg bg-[#F8FAFA] border border-[#DCE6E4] text-center">
              <span className="block text-[10px] font-mono uppercase text-[#586765]">Manual Setup Key</span>
              <code className="text-xs font-mono font-bold text-[#102B46] select-all break-all">{enrollManualKey}</code>
            </div>
          )}
          <div>
            <label htmlFor="enrollOtpCode" className="block text-[11px] font-bold uppercase tracking-wider text-[#586765] mb-1.5">
              Confirm 6-Digit Code
            </label>
            <input
              id="enrollOtpCode"
              name="otpCode"
              type="text"
              inputMode="numeric"
              required
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              onPaste={(e) => {
                e.preventDefault();
                setOtpCode(e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6));
              }}
              placeholder="000000"
              className="w-full h-11 px-3.5 rounded-xl border border-[#DCE6E4] text-center font-mono text-lg font-bold tracking-[0.35em] text-[#102B46] focus:outline-hidden focus:ring-2 focus:ring-[#16B6B8]"
            />
          </div>
          <button
            type="submit"
            disabled={loading || otpCode.length !== 6}
            className="w-full h-11 px-4 rounded-xl font-semibold text-sm bg-[#176B68] text-white hover:bg-[#104E4D] transition-colors shadow-xs disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
          >
            {loading ? 'Activating MFA...' : 'Enable MFA & Continue'}
          </button>
        </form>
      )}

      {step === 'show_recovery_codes' && (
        <RecoveryCodesSuccessCard
          recoveryCodes={recoveryCodes}
          onContinue={() => {
            router.push(pendingRedirect);
            router.refresh();
          }}
        />
      )}

      {isDemoLoginAllowed && step === 'password' && (
        <div className="mt-7 pt-5 border-t border-[#EDF2F1]">
          <span className="text-[10px] font-mono uppercase tracking-wider font-bold text-[#586765] block mb-2.5 text-center">
            Quick Role Demo (Dev Only)
          </span>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => handleDemoLogin('student')}
              disabled={loading}
              className="py-2 px-2 text-center rounded-lg border border-[#16B6B8]/40 bg-[#EBF7F5] hover:bg-[#16B6B8]/20 text-[#176B68] text-xs font-semibold transition-colors cursor-pointer"
            >
              Student
            </button>
            <button
              type="button"
              onClick={() => handleDemoLogin('instructor')}
              disabled={loading}
              className="py-2 px-2 text-center rounded-lg border border-purple-200 bg-purple-50 hover:bg-purple-100 text-purple-700 text-xs font-semibold transition-colors cursor-pointer"
            >
              Instructor
            </button>
            <button
              type="button"
              onClick={() => handleDemoLogin('admin')}
              disabled={loading}
              className="py-2 px-2 text-center rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-semibold transition-colors cursor-pointer"
            >
              Super Admin
            </button>
          </div>
        </div>
      )}

      <div className="mt-6 pt-5 border-t border-[#EDF2F1] text-center text-xs text-[#586765]">
        New learner?{' '}
        <Link
          href={
            redirectTo && redirectTo.startsWith('/') && !redirectTo.startsWith('//')
              ? `/register?redirectTo=${encodeURIComponent(redirectTo)}`
              : '/register'
          }
          className="font-semibold text-[#176B68] hover:text-[#104E4D] hover:underline"
        >
          Create a free student account
        </Link>
      </div>
    </AuthShell>
  );
}
