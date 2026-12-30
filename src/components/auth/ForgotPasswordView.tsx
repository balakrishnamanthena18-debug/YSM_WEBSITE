'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AuthShell } from '@/components/auth/AuthShell';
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
    <AuthShell
      badge={step === 'request' ? 'Account Recovery · Step 1 of 2' : 'Account Recovery · Step 2 of 2'}
      title={step === 'request' ? 'Reset your password' : 'Verify your identity'}
      subtitle={
        step === 'request'
          ? 'Enter your registered email address to receive a single-use six-digit verification code.'
          : 'A verification code has been sent to the email address below if an active account exists.'
      }
    >
      {error && (
        <div
          role="alert"
          className="mb-5 px-3.5 py-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 leading-relaxed"
        >
          {error}
        </div>
      )}

      {infoMessage && step === 'verify' && !error && (
        <div className="mb-5 px-3.5 py-3 rounded-xl bg-[#E6F4F8] border border-[#D7E7ED] text-xs text-[#082734] leading-relaxed">
          {infoMessage}
        </div>
      )}

      {step === 'request' ? (
        <form onSubmit={handleRequestSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="email"
              className="block text-xs font-semibold text-[#082734] mb-1.5"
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
              className="w-full h-11 px-3.5 rounded-xl border border-[#D7E7ED] bg-white text-sm text-[#082734] placeholder:text-[#647E87] focus:outline-hidden focus:ring-2 focus:ring-[#0EA5B7]/30 focus:border-[#094860] transition-colors"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full h-11 px-4 rounded-xl font-semibold text-sm bg-[#094860] text-white hover:bg-[#073649] transition-colors disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            {loading ? 'Sending verification code...' : 'Send Verification Code'}
          </button>

          <p className="text-[11px] text-[#556D76] leading-relaxed pt-1">
            Codes expire after 10 minutes, cannot be reused, and updating your password immediately signs out all prior active sessions.
          </p>
        </form>
      ) : (
        <form onSubmit={handleVerifySubmit} className="space-y-4">
          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-[#F2F8FA] border border-[#D7E7ED] text-xs">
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
              <label className="text-xs font-semibold text-[#082734]">
                Six-digit verification code
              </label>
              <span
                className={`text-xs font-medium tabular-nums ${
                  expiryRemaining > 0 ? 'text-[#4C6670]' : 'text-red-600'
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
                  className={`w-full h-12 text-center text-lg font-semibold tabular-nums text-[#082734] rounded-xl border transition-colors focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#0EA5B7]/30 focus:border-[#094860] ${
                    digit
                      ? 'bg-white border-[#094860]'
                      : 'bg-[#F2F8FA] border-[#D7E7ED]'
                  }`}
                />
              ))}
            </div>

            <div className="mt-2.5 flex items-center justify-between text-xs">
              <span className="text-[#4C6670]">Didn&apos;t receive a code?</span>
              <button
                type="button"
                disabled={resendCooldown > 0 || resending}
                onClick={() => sendOtpRequest(true)}
                className="font-semibold text-[#094860] hover:underline disabled:text-[#647E87] disabled:no-underline cursor-pointer whitespace-nowrap"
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
                className="block text-xs font-semibold text-[#082734]"
              >
                New password
              </label>
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="text-[11px] font-semibold text-[#094860] hover:underline cursor-pointer"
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
              className="w-full h-11 px-3.5 rounded-xl border border-[#D7E7ED] bg-white text-sm text-[#082734] placeholder:text-[#647E87] focus:outline-hidden focus:ring-2 focus:ring-[#0EA5B7]/30 focus:border-[#094860] transition-colors"
            />

            {password.length > 0 && (
              <div className="mt-2">
                <div className="grid grid-cols-4 gap-1.5 h-1">
                  {[1, 2, 3, 4].map((lvl) => (
                    <div
                      key={lvl}
                      className={`rounded-full ${
                        strength.score >= lvl ? strength.color : 'bg-[#E3EEF2]'
                      }`}
                    />
                  ))}
                </div>
                <span className="text-xs text-[#4C6670] mt-1.5 block">
                  Password strength:{' '}
                  <span className="font-semibold text-[#082734]">{strength.label}</span>
                </span>
              </div>
            )}
          </div>

          <div>
            <label
              htmlFor="confirm-password"
              className="block text-xs font-semibold text-[#082734] mb-1.5"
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
              className="w-full h-11 px-3.5 rounded-xl border border-[#D7E7ED] bg-white text-sm text-[#082734] placeholder:text-[#647E87] focus:outline-hidden focus:ring-2 focus:ring-[#0EA5B7]/30 focus:border-[#094860] transition-colors"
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
            className="w-full h-11 px-4 rounded-xl font-semibold text-sm bg-[#094860] text-white hover:bg-[#073649] transition-colors disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            {loading ? 'Updating password...' : 'Update Password'}
          </button>

          <p className="text-[11px] text-[#556D76] leading-relaxed pt-1">
            Updating your password immediately invalidates all prior active sessions.
          </p>
        </form>
      )}

      <div className="mt-6 pt-5 border-t border-[#D7E7ED] flex items-center justify-between text-xs text-[#4C6670]">
        <span>Remembered your password?</span>
        <Link href="/login" className="font-semibold text-[#094860] hover:underline whitespace-nowrap">
          Return to sign in
        </Link>
      </div>
    </AuthShell>
  );
}
