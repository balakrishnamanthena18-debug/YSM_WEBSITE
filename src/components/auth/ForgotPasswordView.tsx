'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  requestPasswordResetAction,
  resetPasswordWithOtpAction,
} from '@/app/actions/password-reset';

const OTP_EXPIRY_SECONDS = 10 * 60;
const RESEND_COOLDOWN_SECONDS = 60;

function evaluatePasswordStrength(pwd: string): {
  score: number;
  label: string;
  color: string;
} {
  if (!pwd) return { score: 0, label: '', color: 'bg-slate-200' };
  let score = 0;
  if (pwd.length >= 8) score++;
  if (/[A-Z]/.test(pwd) && /[a-z]/.test(pwd)) score++;
  if (/\d/.test(pwd)) score++;
  if (/[^A-Za-z0-9]/.test(pwd)) score++;

  if (pwd.length < 8) return { score: 1, label: 'Minimum 8 characters required', color: 'bg-red-500' };
  if (score <= 2) return { score: 2, label: 'Fair', color: 'bg-amber-500' };
  if (score === 3) return { score: 3, label: 'Good', color: 'bg-[#094860]' };
  return { score: 4, label: 'Strong', color: 'bg-emerald-600' };
}

function formatCountdown(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function ForgotPasswordView() {
  const router = useRouter();
  const [step, setStep] = useState<'request' | 'verify'>('request');
  const [email, setEmail] = useState('');
  const [digits, setDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [expiryRemaining, setExpiryRemaining] = useState(0);
  const [resendCooldown, setResendCooldown] = useState(0);

  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    if (step !== 'verify') return;
    const timer = setInterval(() => {
      setExpiryRemaining((prev) => (prev > 0 ? prev - 1 : 0));
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [step]);

  const sendOtpRequest = async (isResend = false) => {
    setError(null);
    if (isResend) {
      setResending(true);
    } else {
      setLoading(true);
    }

    const formData = new FormData();
    formData.append('email', email);

    try {
      const res = await requestPasswordResetAction(null, formData);
      if (res.success) {
        setInfoMessage(
          res.message ||
            'If an account exists for that email address, a verification code has been sent.'
        );
        setDigits(['', '', '', '', '', '']);
        setExpiryRemaining(OTP_EXPIRY_SECONDS);
        setResendCooldown(RESEND_COOLDOWN_SECONDS);
        setStep('verify');
        setTimeout(() => inputRefs.current[0]?.focus(), 50);
      } else {
        setError(res.error || 'Unable to process your request. Please try again.');
      }
    } catch {
      setError('An unexpected error occurred. Please try again.');
    } finally {
      setLoading(false);
      setResending(false);
    }
  };

  const handleRequestSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    await sendOtpRequest(false);
  };

  const handleDigitChange = (index: number, raw: string) => {
    const cleaned = raw.replace(/\D/g, '');
    if (!cleaned) {
      const next = [...digits];
      next[index] = '';
      setDigits(next);
      return;
    }

    if (cleaned.length > 1) {
      const next = [...digits];
      for (let i = 0; i < 6 && index + i < 6; i++) {
        next[index + i] = cleaned[i] || '';
      }
      setDigits(next);
      const focusIdx = Math.min(index + cleaned.length, 5);
      inputRefs.current[focusIdx]?.focus();
      return;
    }

    const next = [...digits];
    next[index] = cleaned;
    setDigits(next);
    if (index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleDigitKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      if (digits[index]) {
        const next = [...digits];
        next[index] = '';
        setDigits(next);
      } else if (index > 0) {
        const next = [...digits];
        next[index - 1] = '';
        setDigits(next);
        inputRefs.current[index - 1]?.focus();
      }
      e.preventDefault();
    } else if (e.key === 'ArrowLeft' && index > 0) {
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    e.preventDefault();
    const next = ['', '', '', '', '', ''];
    for (let i = 0; i < pasted.length; i++) {
      next[i] = pasted[i];
    }
    setDigits(next);
    inputRefs.current[Math.min(pasted.length, 5)]?.focus();
  };

  const handleVerifySubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);

    const otpCode = digits.join('');
    if (!/^\d{6}$/.test(otpCode)) {
      setError('Enter the complete six-digit verification code.');
      return;
    }

    if (password.length < 8) {
      setError('New password must be at least 8 characters long.');
      return;
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match. Re-enter both fields.');
      return;
    }

    setLoading(true);
    const formData = new FormData();
    formData.append('email', email);
    formData.append('otp', otpCode);
    formData.append('password', password);
    formData.append('confirmPassword', confirmPassword);

    try {
      const res = await resetPasswordWithOtpAction(null, formData);
      if (res.success && res.redirectTo) {
        router.push(res.redirectTo);
        router.refresh();
      } else {
        setError(res.error || 'Verification failed. Check the code and try again.');
      }
    } catch {
      setError('An unexpected error occurred. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const strength = evaluatePasswordStrength(password);
  const passwordsMatch = confirmPassword.length > 0 && password === confirmPassword;

  return (
    <div className="min-h-screen bg-white grid grid-cols-1 lg:grid-cols-12">
      {/* Left Enterprise Brand & Security Panel (Desktop) */}
      <aside className="hidden lg:flex lg:col-span-5 bg-[#082734] text-white px-12 py-12 flex-col justify-between border-r border-[#1E3A5F]">
        <div>
          <Link
            href="/"
            className="inline-flex items-center bg-white rounded-lg px-3.5 py-2 shadow-xs"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/logo/ysm-brand-logo.png"
              alt="YSM Infotech"
              className="h-8 w-auto object-contain"
            />
          </Link>

          <div className="mt-12 max-w-sm">
            <p className="text-sm font-medium text-[#93C5FD]">
              YSM Infotech Learning Management System
            </p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-white leading-snug">
              Enterprise account protection
            </h2>
            <p className="mt-3 text-sm text-slate-300 leading-relaxed">
              Password recovery uses single-use verification codes and automatic session revocation to protect your learning and administrative access.
            </p>
          </div>

          <div className="mt-10 max-w-sm border-t border-white/15 pt-8 space-y-5">
            <div className="flex items-baseline gap-3">
              <span
                className={`text-xs font-semibold w-5 shrink-0 ${
                  step === 'request' ? 'text-white' : 'text-[#93C5FD]'
                }`}
              >
                01
              </span>
              <div>
                <div className="text-sm font-medium text-white">
                  Identify your account
                </div>
                <div className="text-xs text-slate-300 mt-0.5">
                  Request a single-use code to your registered email.
                </div>
              </div>
            </div>

            <div className="flex items-baseline gap-3">
              <span
                className={`text-xs font-semibold w-5 shrink-0 ${
                  step === 'verify' ? 'text-white' : 'text-slate-400'
                }`}
              >
                02
              </span>
              <div>
                <div
                  className={`text-sm font-medium ${
                    step === 'verify' ? 'text-white' : 'text-slate-300'
                  }`}
                >
                  Verify your identity
                </div>
                <div className="text-xs text-slate-400 mt-0.5">
                  Confirm the six-digit code and set a new password.
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="max-w-sm border-t border-white/15 pt-6 text-xs text-slate-300 leading-relaxed space-y-2">
          <p>Verification codes expire after 10 minutes and cannot be reused.</p>
          <p>Updating your password immediately invalidates all prior active sessions.</p>
        </div>
      </aside>

      {/* Right Recovery Form Panel */}
      <main className="lg:col-span-7 flex flex-col justify-center px-6 py-10 sm:px-12 lg:px-16 bg-white">
        <div className="w-full max-w-[400px] mx-auto">
          {/* Mobile Brand Header */}
          <div className="lg:hidden mb-8">
            <Link href="/" className="inline-block">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/images/logo/ysm-brand-logo.png"
                alt="YSM Infotech"
                className="h-9 w-auto object-contain"
              />
            </Link>
          </div>

          <div className="mb-7">
            <p className="text-xs font-semibold text-[#094860] mb-1.5">
              {step === 'request' ? 'Step 1 of 2' : 'Step 2 of 2'}
            </p>
            <h1 className="text-2xl font-semibold tracking-tight text-[#082734]">
              {step === 'request' ? 'Account recovery' : 'Verify your identity'}
            </h1>
            <p className="text-sm text-[#475569] mt-2 leading-relaxed">
              {step === 'request'
                ? 'Enter the email address associated with your YSM Infotech account to receive a verification code.'
                : 'A verification code has been sent to the registered email address below if an active account exists.'}
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-5 px-3.5 py-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 leading-relaxed"
            >
              {error}
            </div>
          )}

          {infoMessage && step === 'verify' && !error && (
            <div className="mb-5 px-3.5 py-3 rounded-lg bg-[#F3F6FA] border border-[#E2E8F0] text-xs text-[#082734] leading-relaxed">
              {infoMessage}
            </div>
          )}

          {step === 'request' ? (
            <form onSubmit={handleRequestSubmit} className="space-y-5">
              <div>
                <label
                  htmlFor="email"
                  className="block text-sm font-medium text-[#082734] mb-1.5"
                >
                  Work or registered email address
                </label>
                <input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@company.com"
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-300 bg-white text-sm text-[#082734] placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-[#094860] focus:border-[#094860] transition-colors"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full h-11 px-4 rounded-lg font-semibold text-sm bg-[#082734] text-white hover:bg-[#094860] transition-colors disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                {loading ? 'Sending verification code...' : 'Continue securely'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifySubmit} className="space-y-5">
              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg bg-[#F3F6FA] border border-[#E2E8F0] text-xs">
                <span className="truncate font-medium text-[#082734]">{email}</span>
                <button
                  type="button"
                  onClick={() => {
                    setStep('request');
                    setError(null);
                    setInfoMessage(null);
                  }}
                  className="font-semibold text-[#094860] hover:underline shrink-0 cursor-pointer"
                >
                  Change
                </button>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <label className="text-sm font-medium text-[#082734]">
                    Six-digit verification code
                  </label>
                  <span
                    className={`text-xs font-medium tabular-nums ${
                      expiryRemaining > 0 ? 'text-[#475569]' : 'text-red-600'
                    }`}
                  >
                    {expiryRemaining > 0
                      ? `Expires in ${formatCountdown(expiryRemaining)}`
                      : 'Code expired'}
                  </span>
                </div>

                <div className="grid grid-cols-6 gap-2">
                  {digits.map((digit, idx) => (
                    <input
                      key={idx}
                      ref={(el) => {
                        inputRefs.current[idx] = el;
                      }}
                      type="text"
                      inputMode="numeric"
                      autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                      maxLength={1}
                      aria-label={`Verification code digit ${idx + 1}`}
                      value={digit}
                      onChange={(e) => handleDigitChange(idx, e.target.value)}
                      onKeyDown={(e) => handleDigitKeyDown(idx, e)}
                      onPaste={handleOtpPaste}
                      className={`w-full h-12 text-center text-lg font-semibold tabular-nums text-[#082734] rounded-lg border transition-colors focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#094860] focus:border-[#094860] ${
                        digit
                          ? 'bg-white border-[#094860]'
                          : 'bg-[#F8FAFC] border-slate-300'
                      }`}
                    />
                  ))}
                </div>

                <div className="mt-2.5 flex items-center justify-between text-xs">
                  <span className="text-[#475569]">Didn&apos;t receive a code?</span>
                  <button
                    type="button"
                    disabled={resendCooldown > 0 || resending}
                    onClick={() => sendOtpRequest(true)}
                    className="font-semibold text-[#094860] hover:underline disabled:text-slate-400 disabled:no-underline cursor-pointer whitespace-nowrap"
                  >
                    {resending
                      ? 'Resending...'
                      : resendCooldown > 0
                      ? `Resend in ${resendCooldown}s`
                      : 'Resend code'}
                  </button>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="new-password"
                    className="block text-sm font-medium text-[#082734]"
                  >
                    New password
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="text-xs font-medium text-[#094860] hover:underline cursor-pointer"
                  >
                    {showPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
                <input
                  id="new-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 8 characters"
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-300 bg-white text-sm text-[#082734] placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-[#094860] focus:border-[#094860] transition-colors"
                />

                {password.length > 0 && (
                  <div className="mt-2">
                    <div className="grid grid-cols-4 gap-1.5 h-1">
                      {[1, 2, 3, 4].map((lvl) => (
                        <div
                          key={lvl}
                          className={`rounded-full ${
                            strength.score >= lvl ? strength.color : 'bg-slate-200'
                          }`}
                        />
                      ))}
                    </div>
                    <span className="text-xs text-[#475569] mt-1.5 block">
                      Password strength: <span className="font-medium text-[#082734]">{strength.label}</span>
                    </span>
                  </div>
                )}
              </div>

              <div>
                <label
                  htmlFor="confirm-password"
                  className="block text-sm font-medium text-[#082734] mb-1.5"
                >
                  Confirm new password
                </label>
                <input
                  id="confirm-password"
                  name="confirmPassword"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter new password"
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-300 bg-white text-sm text-[#082734] placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-[#094860] focus:border-[#094860] transition-colors"
                />
                {confirmPassword.length > 0 && (
                  <span
                    className={`text-xs mt-1.5 block ${
                      passwordsMatch ? 'text-emerald-700' : 'text-red-600'
                    }`}
                  >
                    {passwordsMatch ? 'Passwords match' : 'Passwords do not match'}
                  </span>
                )}
              </div>

              <button
                type="submit"
                disabled={loading || expiryRemaining === 0}
                className="w-full h-11 px-4 rounded-lg font-semibold text-sm bg-[#082734] text-white hover:bg-[#094860] transition-colors disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                {loading ? 'Updating password...' : 'Update password'}
              </button>
            </form>
          )}

          <div className="mt-8 pt-6 border-t border-[#E2E8F0] flex items-center justify-between text-xs text-[#475569]">
            <span>Remembered your password?</span>
            <Link href="/login" className="font-semibold text-[#094860] hover:underline whitespace-nowrap">
              Return to sign in
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
