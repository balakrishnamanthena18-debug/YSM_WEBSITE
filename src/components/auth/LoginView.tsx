'use client';

import React, { useMemo, useState } from 'react';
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
import { EmailOtpVerifyPanel } from '@/components/auth/EmailOtpVerifyPanel';
import { buildQrMatrix } from '@/lib/certificates/qr-svg';
import { Container } from '@/components/ui/Container';

interface LoginViewProps {
  resetSuccess?: boolean;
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

export function LoginView({ resetSuccess = false, sessionReplaced = false, redirectTo }: LoginViewProps) {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [step, setStep] = useState<MfaStep>('password');
  const [availableMethods, setAvailableMethods] = useState<Array<'totp' | 'email_otp'>>([]);
  const [totpEnrolled, setTotpEnrolled] = useState(false);
  const [emailOtpSent, setEmailOtpSent] = useState(false);
  const [enrollUri, setEnrollUri] = useState('');
  const [enrollManualKey, setEnrollManualKey] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [pendingRedirect, setPendingRedirect] = useState('/learning');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const qrMatrix = useMemo(() => (enrollUri ? buildQrMatrix(enrollUri) : null), [enrollUri]);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    const formData = new FormData();
    formData.append('email', email);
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
    setLoading(true);
    setError(null);
    try {
      await demoLoginAction(role);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo login is not allowed in this environment.');
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFA] flex flex-col justify-center py-12 sm:px-6 lg:px-8">
      <Container className="sm:mx-auto sm:w-full sm:max-w-md">
        {/* Brand Header */}
        <div className="text-center mb-8">
          <Link href="/" className="inline-block mb-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/logo/ysm-brand-logo.png"
              alt="YSM Infotech"
              className="h-12 w-auto mx-auto object-contain"
            />
          </Link>
          <h1 className="text-2xl font-bold tracking-tight text-[#111817]">
            Sign in to YSM Learning Portal
          </h1>
          <p className="text-xs text-[#586765] mt-1.5">
            Access your enrolled courses, interactive labs, and completion certificates.
          </p>
        </div>

        {/* Login Card */}
        <div className="bg-white py-8 px-6 shadow-sm rounded-2xl border border-[#E3ECEA] sm:px-10">
          {sessionReplaced && (
            <div className="mb-5 p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2.5">
              <svg className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
              <span>Your account was signed in on another device. Please log in again to continue learning.</span>
            </div>
          )}

          {resetSuccess && (
            <div className="mb-5 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
              <svg className="w-4 h-4 shrink-0 text-emerald-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                <polyline points="22 4 12 14.01 9 11.01" />
              </svg>
              <span>Your password has been updated. Sign in with your new password.</span>
            </div>
          )}

          {error && (
            <div className="mb-5 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
              <span>{error}</span>
            </div>
          )}

          {step === 'password' && (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="email" className="block text-xs font-bold uppercase tracking-wider text-[#586765] mb-1 font-mono">
                Email Address
              </label>
              <input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#E3ECEA] text-sm text-[#111817] focus:outline-hidden focus:ring-2 focus:ring-[#16B6B8] focus:border-transparent transition-all"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="password" className="block text-xs font-bold uppercase tracking-wider text-[#586765] font-mono">
                  Password
                </label>
                <Link href="/forgot-password" className="text-xs text-[#176B68] hover:underline">
                  Forgot Password?
                </Link>
              </div>
              <input
                id="password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#E3ECEA] text-sm text-[#111817] focus:outline-hidden focus:ring-2 focus:ring-[#16B6B8] focus:border-transparent transition-all"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full flex items-center justify-center py-3 px-4 rounded-xl font-bold text-sm bg-[#176B68] text-white hover:bg-[#104E4D] transition-colors shadow-sm disabled:opacity-60 cursor-pointer"
            >
              {loading ? 'Authenticating...' : 'Sign In to Portal'}
            </button>
          </form>
          )}

          {step === 'choose_method' && (
            <div className="space-y-3">
              <div className="text-xs text-[#586765] leading-relaxed">
                Choose a two-factor verification method to finish signing in:
              </div>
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
                        setStep('verify_email_otp');
                      } else {
                        setError(res.error || 'Unable to send email code.');
                      }
                    } finally {
                      setLoading(false);
                    }
                  }}
                  className="w-full py-3 px-4 rounded-xl font-bold text-sm bg-[#176B68] text-white hover:bg-[#104E4D] transition-colors cursor-pointer"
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
                  className="w-full py-3 px-4 rounded-xl font-bold text-sm border border-[#E3ECEA] bg-[#F8FAFA] hover:bg-[#EBF7F5] text-[#102B46] transition-colors cursor-pointer"
                >
                  {totpEnrolled ? 'Verify using Authenticator App' : 'Set up & Verify Authenticator App'}
                </button>
              )}
              <div className="text-center text-xs pt-1">
                <button
                  type="button"
                  onClick={() => { setError(null); setStep('password'); }}
                  className="text-[#586765] hover:underline cursor-pointer"
                >
                  Back to sign in
                </button>
              </div>
            </div>
          )}

          {step === 'verify_email_otp' && (
            <EmailOtpVerifyPanel
              initialSent={emailOtpSent}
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
              <div className="text-xs text-[#586765] leading-relaxed">
                Enter the 6-digit verification code from your authenticator app (Google Authenticator, Microsoft Authenticator, or compatible TOTP app).
              </div>
              <div>
                <label htmlFor="otpCode" className="block text-xs font-bold uppercase tracking-wider text-[#586765] mb-1 font-mono">
                  Authenticator Code
                </label>
                <input
                  id="otpCode"
                  name="otpCode"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  required
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E3ECEA] text-center font-mono text-lg tracking-[0.35em] text-[#111817] focus:outline-hidden focus:ring-2 focus:ring-[#16B6B8]"
                />
              </div>
              <button
                type="submit"
                disabled={loading || otpCode.length !== 6}
                className="w-full py-3 px-4 rounded-xl font-bold text-sm bg-[#176B68] text-white hover:bg-[#104E4D] transition-colors shadow-sm disabled:opacity-60 cursor-pointer"
              >
                {loading ? 'Verifying...' : 'Verify & Sign In'}
              </button>
              <div className="flex items-center justify-between text-xs pt-1">
                <button
                  type="button"
                  onClick={() => { setError(null); setStep('verify_recovery'); }}
                  className="text-[#176B68] font-semibold hover:underline cursor-pointer"
                >
                  Use a recovery code
                </button>
                <button
                  type="button"
                  onClick={() => { setError(null); setOtpCode(''); setStep('password'); }}
                  className="text-[#586765] hover:underline cursor-pointer"
                >
                  Back to sign in
                </button>
              </div>
            </form>
          )}

          {step === 'verify_recovery' && (
            <form onSubmit={handleRecoverySubmit} className="space-y-4">
              <div className="text-xs text-[#586765] leading-relaxed">
                Enter one of your single-use 8-character MFA recovery codes.
              </div>
              <div>
                <label htmlFor="recoveryCode" className="block text-xs font-bold uppercase tracking-wider text-[#586765] mb-1 font-mono">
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
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E3ECEA] text-center font-mono text-base tracking-widest text-[#111817] focus:outline-hidden focus:ring-2 focus:ring-[#16B6B8]"
                />
              </div>
              <button
                type="submit"
                disabled={loading || !recoveryCode.trim()}
                className="w-full py-3 px-4 rounded-xl font-bold text-sm bg-[#176B68] text-white hover:bg-[#104E4D] transition-colors shadow-sm disabled:opacity-60 cursor-pointer"
              >
                {loading ? 'Verifying...' : 'Verify Recovery Code'}
              </button>
              <div className="text-center text-xs pt-1">
                <button
                  type="button"
                  onClick={() => { setError(null); setStep('verify_otp'); }}
                  className="text-[#176B68] font-semibold hover:underline cursor-pointer"
                >
                  Back to authenticator code
                </button>
              </div>
            </form>
          )}

          {step === 'enroll_totp' && (
            <form onSubmit={handleMfaEnrollSubmit} className="space-y-4">
              <div className="text-xs text-[#586765] leading-relaxed">
                Scan this QR code with Google Authenticator, Microsoft Authenticator, or any RFC 6238 authenticator app, then enter the 6-digit code to enable two-factor authentication.
              </div>
              {qrMatrix && (
                <div className="flex justify-center p-3 bg-[#F8FAFA] rounded-xl border border-[#E3ECEA]">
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
                <div className="p-2.5 rounded-lg bg-[#F8FAFA] border border-[#E3ECEA] text-center">
                  <span className="block text-[10px] font-mono uppercase text-[#586765]">Manual Setup Key</span>
                  <code className="text-xs font-mono font-bold text-[#102B46] select-all break-all">{enrollManualKey}</code>
                </div>
              )}
              <div>
                <label htmlFor="enrollOtpCode" className="block text-xs font-bold uppercase tracking-wider text-[#586765] mb-1 font-mono">
                  Confirm 6-Digit Code
                </label>
                <input
                  id="enrollOtpCode"
                  name="otpCode"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E3ECEA] text-center font-mono text-lg tracking-[0.35em] text-[#111817] focus:outline-hidden focus:ring-2 focus:ring-[#16B6B8]"
                />
              </div>
              <button
                type="submit"
                disabled={loading || otpCode.length !== 6}
                className="w-full py-3 px-4 rounded-xl font-bold text-sm bg-[#176B68] text-white hover:bg-[#104E4D] transition-colors shadow-sm disabled:opacity-60 cursor-pointer"
              >
                {loading ? 'Activating MFA...' : 'Enable MFA & Continue'}
              </button>
            </form>
          )}

          {step === 'show_recovery_codes' && (
            <div className="space-y-4">
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                Save these one-time recovery codes in a secure place. They are shown <strong>only once</strong> and can each be used once if you lose access to your authenticator app.
              </div>
              <div className="grid grid-cols-2 gap-2 p-3 rounded-xl bg-[#F8FAFA] border border-[#E3ECEA] font-mono text-xs font-bold text-[#102B46] text-center">
                {recoveryCodes.map((code) => (
                  <div key={code} className="py-1.5 px-2 bg-white rounded border border-[#E3ECEA] select-all">
                    {code}
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  router.push(pendingRedirect);
                  router.refresh();
                }}
                className="w-full py-3 px-4 rounded-xl font-bold text-sm bg-[#176B68] text-white hover:bg-[#104E4D] transition-colors shadow-sm cursor-pointer"
              >
                I Have Saved My Recovery Codes — Continue
              </button>
            </div>
          )}

          {/* Quick Demo Access Switcher (Local Development & Testing Only) */}
          {isDemoLoginAllowed && (
            <div className="mt-8 pt-6 border-t border-[#E3ECEA]">
              <span className="text-[11px] font-mono uppercase tracking-wider font-bold text-[#586765] block mb-2 text-center">
                Quick Role-Based Demonstration (Dev Only)
              </span>
              <p className="text-[11px] text-[#8A9795] text-center mb-3">
                Click any role to test instant authorization with pre-seeded database accounts:
              </p>

              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => handleDemoLogin('student')}
                  disabled={loading}
                  className="py-2 px-2 text-center rounded-lg border border-[#16B6B8]/40 bg-[#EBF7F5] hover:bg-[#16B6B8]/20 text-[#176B68] text-xs font-bold transition-colors cursor-pointer"
                >
                  Student
                </button>

                <button
                  type="button"
                  onClick={() => handleDemoLogin('instructor')}
                  disabled={loading}
                  className="py-2 px-2 text-center rounded-lg border border-purple-200 bg-purple-50 hover:bg-purple-100 text-purple-700 text-xs font-bold transition-colors cursor-pointer"
                >
                  Instructor
                </button>

                <button
                  type="button"
                  onClick={() => handleDemoLogin('admin')}
                  disabled={loading}
                  className="py-2 px-2 text-center rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-bold transition-colors cursor-pointer"
                >
                  Super Admin
                </button>
              </div>
            </div>
          )}

          {/* Registration Link */}
          <div className="mt-6 text-center text-xs text-[#586765]">
            New learner?{' '}
            <Link
              href={
                redirectTo && redirectTo.startsWith('/') && !redirectTo.startsWith('//')
                  ? `/register?redirectTo=${encodeURIComponent(redirectTo)}`
                  : '/register'
              }
              className="font-bold text-[#176B68] hover:underline"
            >
              Create a free student account
            </Link>
          </div>
        </div>
      </Container>
    </div>
  );
}
