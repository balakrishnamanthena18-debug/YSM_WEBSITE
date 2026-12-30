'use client';

import React, { useMemo } from 'react';
import { buildQrMatrix } from '@/lib/certificates/qr-svg';

export interface BrandedCertificateProps {
  studentName: string;
  courseTitle: string;
  certificateNumber: string;
  verificationCode: string;
  issuedAt: string;
  accreditationBadge?: string;
  isPreviewDraft?: boolean;
  verifyBaseUrl?: string;
}

export function YsmBrandedCertificate({
  studentName,
  courseTitle,
  certificateNumber,
  verificationCode,
  issuedAt,
  accreditationBadge = 'ISO 9001:2015 Certified',
  isPreviewDraft = false,
  verifyBaseUrl = 'https://ysminfotech.com',
}: BrandedCertificateProps) {
  const resolvedBaseUrl = (
    verifyBaseUrl ||
    process.env.NEXT_PUBLIC_APP_URL ||
    'https://ysminfotech.com'
  ).replace(/\/$/, '');
  const codeParam = verificationCode || certificateNumber;
  const verifyUrl = `${resolvedBaseUrl}/verify?code=${encodeURIComponent(codeParam)}`;

  const qrMatrix = useMemo(() => buildQrMatrix(verifyUrl), [verifyUrl]);
  const qrSize = qrMatrix.length;

  const formattedDate = useMemo(() => {
    const parsed = new Date(issuedAt);
    if (Number.isNaN(parsed.getTime())) return issuedAt;
    return parsed.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  }, [issuedAt]);

  // Scale student name slightly for very long names so A4 landscape proportions never clip
  const nameSizeClass =
    studentName.length > 34
      ? 'text-xl sm:text-3xl print:text-[26pt]'
      : studentName.length > 24
        ? 'text-2xl sm:text-4xl print:text-[30pt]'
        : 'text-2xl sm:text-[40px] print:text-[34pt]';

  return (
    <div
      className="ysm-cert-sheet relative w-full aspect-[297/210] bg-[#F5F3EE] p-3 sm:p-5 print:p-[10mm] text-[#102B46] select-text overflow-hidden shadow-md print:shadow-none print:w-[297mm] print:h-[210mm] print:aspect-auto"
      style={{ printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }}
    >
      {/* Subtle Top & Bottom Brand Accent Bars */}
      <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-[#102B46] via-[#1769AA] to-[#168C83]" />
      <div className="absolute bottom-0 left-0 right-0 h-1.5 bg-gradient-to-r from-[#168C83] via-[#1769AA] to-[#102B46]" />

      {/* Outer Navy Double-Line Frame */}
      <div className="relative h-full w-full bg-white border-2 border-[#102B46] p-2 sm:p-3 print:p-[4mm]">
        {/* Inner Teal Frame */}
        <div className="relative h-full w-full border border-[#168C83]/55 px-5 py-4 sm:px-10 sm:py-7 print:px-[14mm] print:py-[10mm] flex flex-col justify-between">
          {/* Corner Accents */}
          <span className="pointer-events-none absolute top-0 left-0 w-4 h-4 border-t-2 border-l-2 border-[#1769AA]" />
          <span className="pointer-events-none absolute top-0 right-0 w-4 h-4 border-t-2 border-r-2 border-[#1769AA]" />
          <span className="pointer-events-none absolute bottom-0 left-0 w-4 h-4 border-b-2 border-l-2 border-[#1769AA]" />
          <span className="pointer-events-none absolute bottom-0 right-0 w-4 h-4 border-b-2 border-r-2 border-[#1769AA]" />

          {/* Header: Original YSM Logo + Credential Identifiers */}
          <div className="flex items-start justify-between gap-4 border-b border-[#102B46]/12 pb-3 sm:pb-4">
            <div className="flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/images/logo/ysm-brand-logo.webp"
                alt="YSM Infotech"
                className="h-8 sm:h-11 print:h-12 w-auto object-contain"
              />
            </div>

            <div className="text-right space-y-1">
              <span className="inline-block px-2.5 py-0.5 rounded-full text-[9px] sm:text-[10px] font-mono font-bold uppercase tracking-wider bg-[#F5F3EE] text-[#102B46] border border-[#168C83]/40">
                {accreditationBadge}
              </span>
              <div className="font-mono text-[10px] sm:text-xs font-bold text-[#102B46]">
                {certificateNumber}
              </div>
              {isPreviewDraft && (
                <div className="font-mono text-[9px] uppercase tracking-wider text-amber-700 font-bold">
                  Pre-Issuance Preview
                </div>
              )}
            </div>
          </div>

          {/* Center Academic Body */}
          <div className="my-auto py-2 sm:py-4 text-center space-y-2 sm:space-y-3.5">
            <div className="text-[10px] sm:text-xs font-mono font-bold uppercase tracking-[0.26em] text-[#1769AA]">
              Certificate of Achievement
            </div>

            <p className="text-[11px] sm:text-sm text-[#475569]">
              This is to proudly certify that
            </p>

            <h2
              className={`${nameSizeClass} font-bold text-[#102B46] tracking-tight leading-tight break-words px-2`}
              style={{ fontFamily: "Georgia, 'Times New Roman', Times, serif" }}
            >
              {studentName}
            </h2>

            <div className="mx-auto w-24 sm:w-36 h-[1.5px] bg-gradient-to-r from-transparent via-[#168C83] to-transparent" />

            <p className="text-[11px] sm:text-sm text-[#475569] max-w-xl mx-auto leading-relaxed">
              has successfully completed all prescribed curriculum requirements and practical training in
            </p>

            <h3 className="text-base sm:text-2xl print:text-[20pt] font-bold text-[#168C83] leading-snug break-words px-2">
              {courseTitle}
            </h3>
          </div>

          {/* Footer: Date & Code | Authorized Signatory | Scannable QR Verification */}
          <div className="grid grid-cols-3 items-end gap-3 sm:gap-6 border-t border-[#102B46]/12 pt-3 sm:pt-4">
            {/* Left: Issue Date & Verification Code */}
            <div className="text-left space-y-1">
              <div>
                <span className="block text-[8.5px] sm:text-[10px] font-mono uppercase tracking-wider text-[#64748B]">
                  Completion Date
                </span>
                <span className="text-[10px] sm:text-xs font-bold text-[#102B46]">
                  {formattedDate}
                </span>
              </div>
              <div>
                <span className="block text-[8.5px] sm:text-[10px] font-mono uppercase tracking-wider text-[#64748B]">
                  Verification Code
                </span>
                <span className="text-[10px] sm:text-xs font-mono font-semibold text-[#1769AA]">
                  {verificationCode}
                </span>
              </div>
            </div>

            {/* Center: Authorized Signatory */}
            <div className="text-center space-y-1 pb-0.5">
              <div className="mx-auto w-28 sm:w-40 border-b border-[#102B46]/45 pb-1 text-[10px] sm:text-xs font-semibold text-[#102B46]">
                YSM Infotech
              </div>
              <span className="block text-[8.5px] sm:text-[10px] font-mono uppercase tracking-wider text-[#64748B]">
                Authorized Signatory
              </span>
              <span className="block text-[8px] sm:text-[9.5px] text-[#64748B]">
                Academic &amp; Certification Office
              </span>
            </div>

            {/* Right: QR Code & Clickable Verification URL */}
            <div className="flex flex-col items-end justify-end gap-1 text-right">
              <div className="p-1 bg-white border border-[#102B46]/20 rounded">
                <svg
                  viewBox={`0 0 ${qrSize + 2} ${qrSize + 2}`}
                  className="w-12 h-12 sm:w-14 sm:h-14 print:w-[16mm] print:h-[16mm]"
                  role="img"
                  aria-label={`QR verification code for ${codeParam}`}
                >
                  <rect width={qrSize + 2} height={qrSize + 2} fill="#FFFFFF" />
                  {qrMatrix.map((row, r) =>
                    row.map((dark, c) =>
                      dark ? (
                        <rect
                          key={`${r}-${c}`}
                          x={c + 1}
                          y={r + 1}
                          width={1}
                          height={1}
                          fill="#102B46"
                        />
                      ) : null
                    )
                  )}
                </svg>
              </div>
              <span className="text-[8px] sm:text-[9px] font-mono font-bold uppercase tracking-wider text-[#102B46]">
                SCAN TO VERIFY
              </span>
              <span className="text-[7.5px] sm:text-[8.5px] text-[#475569] leading-tight">
                Verify this certificate online:
              </span>
              <a
                href={verifyUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[7.5px] sm:text-[8.5px] font-mono text-[#1769AA] hover:text-[#102B46] underline break-all max-w-[165px] sm:max-w-[215px] print:max-w-[68mm] leading-tight"
              >
                {verifyUrl}
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
