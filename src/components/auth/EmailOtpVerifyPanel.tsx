'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { sendMfaEmailOtpAction, verifyMfaEmailOtpAction } from '@/app/actions/auth';

interface EmailOtpVerifyPanelProps {
  initialSent?: boolean;
  redirectTo?: string;
  onError: (msg: string | null) => void;
  onBack?: () => void;
  backLabel?: string;
}

export function EmailOtpVerifyPanel({
  initialSent = false,
  redirectTo,
  onError,
  onBack,
  backLabel = 'Choose another method',
}: EmailOtpVerifyPanelProps) {
  const router = useRouter();
  const [otpCode, setOtpCode] = useState('');
  const [sent, setSent] = useState(initialSent);
  const [cooldown, setCooldown] = useState(initialSent ? 60 : 0);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const handleSendOtp = async () => {
    onError(null);
    setLoading(true);
    try {
      const res = await sendMfaEmailOtpAction();
      if (res.emailOtpSent) {
        setSent(true);
        setCooldown(60);
      } else {
        if (typeof res.cooldownSeconds === 'number') {
          setCooldown(res.cooldownSeconds);
        }
        onError(res.error || 'Unable to send verification code.');
      }
    } catch {
      onError('An unexpected error occurred while sending email verification.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (loading || otpCode.length !== 6) return;
    onError(null);
    setLoading(true);
    const formData = new FormData();
    formData.append('otpCode', otpCode);
    if (redirectTo) formData.append('redirectTo', redirectTo);

    try {
      const res = await verifyMfaEmailOtpAction(null, formData);
      if (res.success && res.redirectTo) {
        router.push(res.redirectTo);
        router.refresh();
      } else {
        onError(res.error || 'Invalid verification code.');
      }
    } catch {
      onError('An unexpected error occurred. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleVerify} className="space-y-4">
      <div className="text-xs text-[#586765] leading-relaxed">
        {sent
          ? 'A 6-digit verification code has been sent to your registered email address. It expires in 5 minutes.'
          : 'Click below to receive a 6-digit verification code at your registered email address.'}
      </div>

      {!sent ? (
        <button
          type="button"
          onClick={handleSendOtp}
          disabled={loading}
          className="w-full py-3 px-4 rounded-xl font-bold text-sm bg-[#176B68] text-white hover:bg-[#104E4D] transition-colors shadow-sm disabled:opacity-60 cursor-pointer"
        >
          {loading ? 'Sending Email Code...' : 'Send Verification Code to Email'}
        </button>
      ) : (
        <>
          <div>
            <label
              htmlFor="emailOtpCode"
              className="block text-xs font-bold uppercase tracking-wider text-[#586765] mb-1 font-mono"
            >
              Email Verification Code
            </label>
            <input
              id="emailOtpCode"
              name="otpCode"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              onPaste={(e) => {
                e.preventDefault();
                const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
                setOtpCode(pasted);
              }}
              placeholder="000000"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#E3ECEA] text-center font-mono text-lg tracking-[0.35em] text-[#111817] focus:outline-hidden focus:ring-2 focus:ring-[#16B6B8]"
            />
            {otpCode.length > 0 && otpCode.length < 6 && (
              <p className="mt-1.5 text-[11px] text-[#586765] text-center" aria-live="polite">
                Enter all 6 digits to verify ({otpCode.length}/6).
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={loading || otpCode.length !== 6}
            className="w-full py-3 px-4 rounded-xl font-bold text-sm bg-[#176B68] text-white hover:bg-[#104E4D] transition-colors shadow-sm disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
          >
            {loading ? 'Verifying...' : 'Verify Email Code & Sign In'}
          </button>

          <div className="flex items-center justify-between text-xs pt-1">
            <button
              type="button"
              disabled={loading || cooldown > 0}
              onClick={handleSendOtp}
              className="text-[#176B68] font-semibold hover:underline disabled:text-[#8A9795] disabled:no-underline cursor-pointer"
            >
              {cooldown > 0 ? `Resend code in ${cooldown}s` : 'Resend email code'}
            </button>
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="text-[#586765] hover:underline cursor-pointer"
              >
                {backLabel}
              </button>
            )}
          </div>
        </>
      )}

      {!sent && onBack && (
        <div className="text-center text-xs pt-1">
          <button
            type="button"
            onClick={onBack}
            className="text-[#586765] hover:underline cursor-pointer"
          >
            {backLabel}
          </button>
        </div>
      )}
    </form>
  );
}
