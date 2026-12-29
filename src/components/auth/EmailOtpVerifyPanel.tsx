'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { sendMfaEmailOtpAction, verifyMfaEmailOtpAction } from '@/app/actions/auth';

interface EmailOtpVerifyPanelProps {
  initialSent?: boolean;
  initialCooldownSeconds?: number;
  redirectTo?: string;
  onError?: (msg: string | null) => void;
  onBack?: () => void;
  backLabel?: string;
}

const OTP_LENGTH = 6;

export function EmailOtpVerifyPanel({
  initialSent = false,
  initialCooldownSeconds,
  redirectTo,
  onError,
  onBack,
  backLabel = 'Choose another method',
}: EmailOtpVerifyPanelProps) {
  const router = useRouter();
  const [digits, setDigits] = useState<string[]>(() => Array(OTP_LENGTH).fill(''));
  const [sent, setSent] = useState(initialSent);
  const [cooldown, setCooldown] = useState(
    typeof initialCooldownSeconds === 'number'
      ? Math.max(0, initialCooldownSeconds)
      : initialSent
      ? 60
      : 0
  );
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendMessage, setResendMessage] = useState<string | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [verifiedSuccess, setVerifiedSuccess] = useState(false);
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);

  const otpCode = digits.join('');

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  // Clear parent general-login error when entering OTP panel so contexts stay isolated
  useEffect(() => {
    onError?.(null);
  }, [onError]);

  const applyPastedCode = (raw: string, startIndex = 0) => {
    const cleaned = raw.replace(/\D/g, '');
    if (!cleaned) return;
    const next = [...digits];
    if (cleaned.length >= OTP_LENGTH) {
      for (let i = 0; i < OTP_LENGTH; i++) {
        next[i] = cleaned[i] || '';
      }
      setDigits(next);
      inputRefs.current[OTP_LENGTH - 1]?.focus();
      return;
    }
    let idx = startIndex;
    for (const ch of cleaned) {
      if (idx >= OTP_LENGTH) break;
      next[idx] = ch;
      idx += 1;
    }
    setDigits(next);
    const focusIdx = Math.min(idx, OTP_LENGTH - 1);
    inputRefs.current[focusIdx]?.focus();
  };

  const handleDigitChange = (index: number, raw: string) => {
    setPanelError(null);
    const onlyDigits = raw.replace(/\D/g, '');
    if (onlyDigits.length === 0) {
      const next = [...digits];
      next[index] = '';
      setDigits(next);
      return;
    }
    if (onlyDigits.length > 1) {
      applyPastedCode(onlyDigits, index);
      return;
    }
    const next = [...digits];
    next[index] = onlyDigits;
    setDigits(next);
    if (index < OTP_LENGTH - 1) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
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
      return;
    }
    if (e.key === 'ArrowLeft' && index > 0) {
      e.preventDefault();
      inputRefs.current[index - 1]?.focus();
      return;
    }
    if (e.key === 'ArrowRight' && index < OTP_LENGTH - 1) {
      e.preventDefault();
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleSendOtp = async () => {
    if (loading || resending || cooldown > 0) return;
    setPanelError(null);
    setResendMessage(null);
    onError?.(null);
    setResending(true);
    try {
      const res = await sendMfaEmailOtpAction();
      if (res.emailOtpSent) {
        setSent(true);
        setCooldown(60);
        setDigits(Array(OTP_LENGTH).fill(''));
        setResendMessage('A new 6-digit verification code has been sent.');
        setTimeout(() => inputRefs.current[0]?.focus(), 50);
      } else {
        if (typeof res.cooldownSeconds === 'number' && res.cooldownSeconds > 0) {
          setCooldown(res.cooldownSeconds);
          setSent(true);
          setResendMessage(`Please wait ${res.cooldownSeconds}s before requesting another code.`);
        } else {
          setPanelError(res.error || 'Unable to send verification code.');
        }
      }
    } catch {
      setPanelError('An unexpected error occurred while sending email verification.');
    } finally {
      setResending(false);
    }
  };

  const handleVerify = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (loading || verifiedSuccess || otpCode.length !== OTP_LENGTH) return;
    setPanelError(null);
    setResendMessage(null);
    onError?.(null);
    setLoading(true);
    const formData = new FormData();
    formData.append('otpCode', otpCode);
    if (redirectTo) formData.append('redirectTo', redirectTo);

    try {
      const res = await verifyMfaEmailOtpAction(null, formData);
      if (res.success && res.redirectTo) {
        setVerifiedSuccess(true);
        router.push(res.redirectTo);
        router.refresh();
      } else {
        setPanelError(res.error || 'Invalid verification code.');
      }
    } catch {
      setPanelError('An unexpected error occurred. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleVerify} className="space-y-5" noValidate>
      <div className="p-3.5 rounded-xl bg-[#F4F8F7] border border-[#DCE6E4] flex items-start gap-2.5">
        <svg className="w-4 h-4 shrink-0 text-[#176B68] mt-0.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <rect x="2" y="4" width="20" height="16" rx="2" />
          <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
        </svg>
        <p className="text-xs text-[#3F514E] leading-relaxed">
          {sent
            ? 'A 6-digit verification code has been sent to your registered email address. It expires in 5 minutes.'
            : 'Request a 6-digit verification code to be sent to your registered email address.'}
        </p>
      </div>

      {panelError && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2"
        >
          <svg className="w-4 h-4 shrink-0 mt-0.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="8" x2="12" y2="12" />
            <line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
          <span>{panelError}</span>
        </div>
      )}

      {verifiedSuccess && (
        <div
          role="status"
          className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2"
        >
          <svg className="w-4 h-4 shrink-0 text-emerald-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
            <polyline points="22 4 12 14.01 9 11.01" />
          </svg>
          <span>Verification successful. Signing you in...</span>
        </div>
      )}

      {!sent ? (
        <button
          type="button"
          onClick={handleSendOtp}
          disabled={resending}
          className="w-full h-11 px-4 rounded-xl font-semibold text-sm bg-[#176B68] text-white hover:bg-[#104E4D] transition-colors shadow-xs disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
        >
          {resending ? 'Sending Email Code...' : 'Send Verification Code to Email'}
        </button>
      ) : (
        <>
          <fieldset className="space-y-2">
            <legend className="block text-[11px] font-bold uppercase tracking-wider text-[#586765] mb-2">
              Enter 6-Digit Email Code
            </legend>
            <div className="grid grid-cols-6 gap-2 sm:gap-2.5">
              {digits.map((digit, index) => (
                <input
                  key={index}
                  ref={(el) => {
                    inputRefs.current[index] = el;
                  }}
                  type="text"
                  inputMode="numeric"
                  autoComplete={index === 0 ? 'one-time-code' : 'off'}
                  aria-label={`Verification digit ${index + 1} of 6`}
                  value={digit}
                  disabled={loading || verifiedSuccess}
                  onChange={(e) => handleDigitChange(index, e.target.value)}
                  onKeyDown={(e) => handleKeyDown(index, e)}
                  onPaste={(e) => {
                    e.preventDefault();
                    setPanelError(null);
                    applyPastedCode(e.clipboardData.getData('text'), index);
                  }}
                  className={`w-full h-12 sm:h-13 rounded-xl border text-center font-mono text-lg font-bold text-[#102B46] transition-all focus:outline-hidden focus:ring-2 focus:ring-[#16B6B8] focus:border-[#176B68] disabled:opacity-60 ${
                    digit
                      ? 'border-[#176B68] bg-[#F2FBF9]'
                      : 'border-[#DCE6E4] bg-white'
                  }`}
                />
              ))}
            </div>
            {otpCode.length > 0 && otpCode.length < OTP_LENGTH && (
              <p className="text-[11px] text-[#586765] text-center pt-0.5" aria-live="polite">
                Enter all 6 digits to verify ({otpCode.length}/6).
              </p>
            )}
          </fieldset>

          <button
            type="submit"
            disabled={loading || verifiedSuccess || otpCode.length !== OTP_LENGTH}
            className="w-full h-11 px-4 rounded-xl font-semibold text-sm bg-[#176B68] text-white hover:bg-[#104E4D] transition-colors shadow-xs disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer flex items-center justify-center gap-2"
          >
            {loading ? (
              <>
                <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" aria-hidden="true" />
                Verifying...
              </>
            ) : verifiedSuccess ? (
              'Verified!'
            ) : (
              'Verify Email Code & Sign In'
            )}
          </button>

          {/* Resend Context — strictly scoped inside OTP panel */}
          <div className="pt-1 border-t border-[#EDF2F1] space-y-2">
            {resendMessage && (
              <p className="text-[11px] text-[#176B68] text-center font-medium" aria-live="polite">
                {resendMessage}
              </p>
            )}
            <div className="flex items-center justify-between text-xs">
              <button
                type="button"
                disabled={loading || resending || cooldown > 0}
                onClick={handleSendOtp}
                className="text-[#176B68] font-semibold hover:underline disabled:text-[#7E8E8B] disabled:no-underline disabled:cursor-not-allowed cursor-pointer"
              >
                {resending
                  ? 'Sending...'
                  : cooldown > 0
                  ? `Resend code in ${cooldown}s`
                  : 'Resend email code'}
              </button>
              {onBack && (
                <button
                  type="button"
                  onClick={onBack}
                  className="text-[#586765] hover:text-[#102B46] hover:underline cursor-pointer"
                >
                  {backLabel}
                </button>
              )}
            </div>
          </div>
        </>
      )}

      {!sent && onBack && (
        <div className="text-center text-xs pt-1">
          <button
            type="button"
            onClick={onBack}
            className="text-[#586765] hover:text-[#102B46] hover:underline cursor-pointer"
          >
            {backLabel}
          </button>
        </div>
      )}
    </form>
  );
}
