'use client';

import React, { useState, useTransition, useEffect } from 'react';
import { verifyCertificatePublicAction } from '@/app/actions/verify';
import type { PublicCertificateVerificationResult } from '@/lib/certificates/service';

interface PublicVerifyClientProps {
  initialCode?: string;
}

export function PublicVerifyClient({ initialCode = '' }: PublicVerifyClientProps) {
  const [query, setQuery] = useState(initialCode);
  const [result, setResult] = useState<PublicCertificateVerificationResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const runLookup = (codeToCheck: string) => {
    const clean = codeToCheck.trim();
    if (!clean) return;
    startTransition(async () => {
      setError(null);
      setResult(null);
      const res = await verifyCertificatePublicAction(clean);
      if (!res.success || !res.result) {
        setError(res.error || 'Could not verify certificate.');
        return;
      }
      setResult(res.result);
    });
  };

  useEffect(() => {
    if (initialCode.trim().length >= 4) {
      runLookup(initialCode);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runLookup(query);
  };

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-2xl border border-[#E3ECEA] p-6 shadow-xs space-y-4"
      >
        <label
          htmlFor="certificate-verify-input"
          className="block text-xs font-mono font-bold uppercase tracking-wider text-[#586765]"
        >
          Certificate Number or Verification Code
        </label>
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            id="certificate-verify-input"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="e.g. YSM-CERT-2026-A1B2C3D4"
            maxLength={64}
            required
            className="flex-1 h-11 px-4 rounded-xl border border-[#E3ECEA] font-mono text-sm text-[#111817] focus:outline-none focus:border-[#176B68]"
          />
          <button
            type="submit"
            disabled={isPending}
            className="h-11 px-6 rounded-xl bg-[#176B68] hover:bg-[#104E4D] text-white text-xs font-bold cursor-pointer disabled:opacity-50 transition-colors"
          >
            {isPending ? 'Verifying...' : 'Verify Credential'}
          </button>
        </div>
        {error && (
          <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
            {error}
          </p>
        )}
      </form>

      {result && result.status === 'not_found' && (
        <div className="bg-white rounded-2xl border border-[#E3ECEA] p-6 text-center space-y-1">
          <div className="text-sm font-bold text-[#111817]">Certificate Not Found</div>
          <p className="text-xs text-[#586765]">
            No matching certificate was found. Please verify the certificate number or verification code and try again.
          </p>
        </div>
      )}

      {result && (result.status === 'valid' || result.status === 'revoked') && (
        <div
          className={`bg-white rounded-2xl border-2 p-6 sm:p-8 space-y-4 shadow-xs ${
            result.status === 'valid' ? 'border-emerald-300' : 'border-rose-300'
          }`}
        >
          <div className="flex items-center justify-between gap-4 border-b border-[#E3ECEA] pb-4">
            <span className="font-mono text-xs font-bold text-[#102B46]">
              {result.certificateNumber}
            </span>
            <span
              className={`px-3 py-1 rounded-full text-xs font-bold uppercase font-mono ${
                result.status === 'valid'
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-rose-50 text-rose-700 border border-rose-200'
              }`}
            >
              {result.status === 'valid' ? 'Valid Credential' : 'Revoked'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <span className="block font-mono uppercase text-[10px] text-[#586765]">
                Recipient Name
              </span>
              <span className="text-sm font-bold text-[#111817]">{result.studentName}</span>
            </div>
            <div>
              <span className="block font-mono uppercase text-[10px] text-[#586765]">
                Course Completed
              </span>
              <span className="text-sm font-bold text-[#176B68]">{result.courseTitle}</span>
            </div>
            <div>
              <span className="block font-mono uppercase text-[10px] text-[#586765]">
                Issue Date
              </span>
              <span className="font-semibold text-[#111817]">
                {result.issuedAt
                  ? new Date(result.issuedAt).toLocaleDateString('en-IN', {
                      day: 'numeric',
                      month: 'long',
                      year: 'numeric',
                    })
                  : '—'}
              </span>
            </div>
            <div>
              <span className="block font-mono uppercase text-[10px] text-[#586765]">
                Accreditation
              </span>
              <span className="font-semibold text-[#111817]">
                {result.accreditationBadge || 'ISO 9001:2015 Certified'}
              </span>
            </div>
          </div>

          {result.status === 'revoked' && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800">
              <strong>Revoked</strong>
              {result.revokedAt
                ? ` on ${new Date(result.revokedAt).toLocaleDateString('en-IN')}`
                : ''}
              . This credential is no longer valid.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
