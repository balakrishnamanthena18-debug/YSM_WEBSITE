'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { confirmMfaEnrollmentAction } from '@/app/actions/auth';
import { buildQrMatrix } from '@/lib/certificates/qr-svg';

interface MfaEnrollmentPanelProps {
  otpAuthUri: string;
  manualKey: string;
  redirectTo?: string;
  onError: (msg: string | null) => void;
}

export function MfaEnrollmentPanel({
  otpAuthUri,
  manualKey,
  redirectTo,
  onError,
}: MfaEnrollmentPanelProps) {
  const router = useRouter();
  const [otpCode, setOtpCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [pendingRedirect, setPendingRedirect] = useState('/learning');

  const qrMatrix = useMemo(() => (otpAuthUri ? buildQrMatrix(otpAuthUri) : null), [otpAuthUri]);

  const handleConfirm = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    onError(null);
    setLoading(true);
    const formData = new FormData();
    formData.append('otpCode', otpCode);
    if (redirectTo) formData.append('redirectTo', redirectTo);

    try {
      const res = await confirmMfaEnrollmentAction(null, formData);
      if (res.success && res.recoveryCodes && res.redirectTo) {
        setRecoveryCodes(res.recoveryCodes);
        setPendingRedirect(res.redirectTo);
      } else if (res.success && res.redirectTo) {
        router.push(res.redirectTo);
        router.refresh();
      } else {
        onError(res.error || 'Unable to verify authenticator setup.');
      }
    } catch {
      onError('An unexpected error occurred. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  if (recoveryCodes) {
    return (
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
    );
  }

  return (
    <form onSubmit={handleConfirm} className="space-y-4">
      <div className="text-xs text-[#586765] leading-relaxed">
        Scan this QR code with Google Authenticator, Microsoft Authenticator, or any RFC 6238 authenticator app, then enter the 6-digit code to activate two-factor authentication.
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
      {manualKey && (
        <div className="p-2.5 rounded-lg bg-[#F8FAFA] border border-[#E3ECEA] text-center">
          <span className="block text-[10px] font-mono uppercase text-[#586765]">Manual Setup Key</span>
          <code className="text-xs font-mono font-bold text-[#102B46] select-all break-all">{manualKey}</code>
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
  );
}
