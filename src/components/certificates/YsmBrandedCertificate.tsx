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
      ? 'text-lg sm:text-2xl lg:text-[26px] print:text-[26pt]'
      : studentName.length > 24
        ? 'text-xl sm:text-[26px] lg:text-[30px] print:text-[30pt]'
        : 'text-2xl sm:text-[30px] lg:text-[34px] print:text-[34pt]';

  const paperTextureStyle: React.CSSProperties = {
    backgroundColor: '#FAF8F1',
    backgroundImage:
      'radial-gradient(rgba(184, 154, 90, 0.06) 0.75px, transparent 0.75px), radial-gradient(rgba(18, 59, 73, 0.03) 0.75px, transparent 0.75px)',
    backgroundSize: '18px 18px',
    backgroundPosition: '0 0, 9px 9px',
    printColorAdjust: 'exact',
    WebkitPrintColorAdjust: 'exact',
  };

  return (
    <div
      className="ysm-cert-sheet relative w-full sm:aspect-[297/210] p-2.5 sm:p-4 print:p-[9mm] text-[#123B49] select-text overflow-hidden rounded-sm shadow-[0_14px_40px_rgba(18,59,73,0.12)] print:shadow-none print:rounded-none print:w-[297mm] print:h-[210mm] print:aspect-auto"
      style={paperTextureStyle}
    >
      {/* Subtle Top & Bottom Deep Navy-Teal Edge Hairlines */}
      <div className="pointer-events-none absolute top-0 left-0 right-0 h-[3px] bg-[#123B49]" />
      <div className="pointer-events-none absolute bottom-0 left-0 right-0 h-[3px] bg-[#123B49]" />

      {/* Outer Champagne Gold Border */}
      <div className="relative h-full w-full border-[2px] border-[#B89A5A] p-1.5 sm:p-2 print:p-[3mm]">
        {/* Inner Fine Champagne Gold Border */}
        <div className="relative h-full w-full border border-[#B89A5A]/75 px-4 py-4 sm:px-7 sm:py-4 lg:px-8 lg:py-5 print:px-[14mm] print:py-[10mm] flex flex-col justify-between gap-3 sm:gap-2 print:gap-0">
          {/* Sophisticated Corner Ornaments */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -top-[1px] -left-[1px] w-4 h-4 sm:w-5 sm:h-5 print:w-6 print:h-6 border-t-[3px] border-l-[3px] border-[#123B49]"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -top-[1px] -right-[1px] w-4 h-4 sm:w-5 sm:h-5 print:w-6 print:h-6 border-t-[3px] border-r-[3px] border-[#123B49]"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-[1px] -left-[1px] w-4 h-4 sm:w-5 sm:h-5 print:w-6 print:h-6 border-b-[3px] border-l-[3px] border-[#123B49]"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-[1px] -right-[1px] w-4 h-4 sm:w-5 sm:h-5 print:w-6 print:h-6 border-b-[3px] border-r-[3px] border-[#123B49]"
          />
          {/* Subtle Inner Gold Diamond Corner Nodes */}
          <span
            aria-hidden="true"
            className="pointer-events-none hidden sm:block absolute top-1.5 left-1.5 w-1.5 h-1.5 rotate-45 bg-[#B89A5A]"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none hidden sm:block absolute top-1.5 right-1.5 w-1.5 h-1.5 rotate-45 bg-[#B89A5A]"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none hidden sm:block absolute bottom-1.5 left-1.5 w-1.5 h-1.5 rotate-45 bg-[#B89A5A]"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none hidden sm:block absolute bottom-1.5 right-1.5 w-1.5 h-1.5 rotate-45 bg-[#B89A5A]"
          />

          {/* Header: Prominent Official YSM INFOTECH Logo + ISO Reference */}
          <div className="relative flex flex-col items-center text-center border-b border-[#B89A5A]/40 pb-2.5 sm:pb-2.5 print:pb-4">
            {/* Credential ID top-right on desktop/print */}
            <div className="hidden sm:flex flex-col items-end text-right absolute right-0 top-0 space-y-0.5">
              <span className="px-2 py-0.5 rounded-sm text-[8px] lg:text-[8.5px] print:text-[9pt] font-mono font-bold uppercase tracking-wider bg-[#123B49]/5 text-[#123B49] border border-[#B89A5A]/60">
                {accreditationBadge}
              </span>
              <span className="font-mono text-[8.5px] lg:text-[9px] print:text-[9.5pt] font-semibold text-[#526A73] tracking-wide">
                ID: {certificateNumber}
              </span>
              {isPreviewDraft && (
                <span className="font-mono text-[7.5px] uppercase tracking-wider text-[#B89A5A] font-bold">
                  Sample Preview
                </span>
              )}
            </div>

            {/* Official YSM Infotech Logo */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/logo/ysm-brand-logo.webp"
              alt="YSM Infotech"
              className="h-9 sm:h-9 lg:h-10 print:h-[14mm] w-auto object-contain"
            />
            <div className="mt-1.5 sm:hidden flex flex-wrap items-center justify-center gap-1.5 text-[8.5px] font-mono text-[#526A73]">
              <span className="font-bold text-[#123B49]">{accreditationBadge}</span>
              <span>&bull;</span>
              <span>ID: {certificateNumber}</span>
            </div>
          </div>

          {/* Center Institutional Body */}
          <div className="my-auto py-1 sm:py-1 print:py-4 text-center space-y-2 sm:space-y-1.5 lg:space-y-2 print:space-y-3.5">
            <div
              className="text-[14px] sm:text-[16px] lg:text-[18px] print:text-[20pt] font-bold uppercase tracking-[0.18em] text-[#123B49] leading-tight"
              style={{ fontFamily: "Georgia, 'Times New Roman', Times, serif" }}
            >
              Certificate of Completion
            </div>

            <div className="flex items-center justify-center gap-2">
              <span className="h-[1px] w-10 sm:w-16 bg-[#B89A5A]/70" />
              <span className="w-1.5 h-1.5 rotate-45 bg-[#B89A5A]" aria-hidden="true" />
              <span className="h-[1px] w-10 sm:w-16 bg-[#B89A5A]/70" />
            </div>

            <p className="text-[11px] sm:text-[11.5px] lg:text-[12px] print:text-[11.5pt] text-[#526A73] tracking-wide">
              This is to proudly certify that
            </p>

            <h2
              className={`${nameSizeClass} font-bold text-[#123B49] tracking-tight leading-tight break-words px-2`}
              style={{ fontFamily: "Georgia, 'Times New Roman', Times, serif" }}
            >
              {studentName}
            </h2>

            <div className="mx-auto w-32 sm:w-48 lg:w-56 h-[1px] bg-[#B89A5A]/65" />

            <p className="text-[11px] sm:text-[11px] lg:text-[12px] print:text-[11.5pt] text-[#526A73] max-w-lg mx-auto leading-snug">
              has successfully completed all prescribed curriculum requirements and practical training in
            </p>

            <h3 className="text-base sm:text-[17px] lg:text-[19px] print:text-[19pt] font-bold text-[#176B70] leading-snug tracking-tight break-words px-2">
              {courseTitle}
            </h3>
          </div>

          {/* Footer: Date & Verification Code | Authorized Signatory | Scannable QR Verification */}
          <div className="grid grid-cols-3 items-end gap-2 sm:gap-4 border-t border-[#B89A5A]/40 pt-2.5 sm:pt-2.5 print:pt-4">
            {/* Left: Issue Date & Verification Code */}
            <div className="text-left space-y-1">
              <div>
                <span className="block text-[7.5px] sm:text-[8px] print:text-[8.5pt] font-mono uppercase tracking-wider text-[#526A73]">
                  Completion Date
                </span>
                <span className="text-[9.5px] sm:text-[10.5px] print:text-[10.5pt] font-bold text-[#123B49] leading-tight block">
                  {formattedDate}
                </span>
              </div>
              <div>
                <span className="block text-[7.5px] sm:text-[8px] print:text-[8.5pt] font-mono uppercase tracking-wider text-[#526A73]">
                  Verification Code
                </span>
                <span className="text-[8.5px] sm:text-[10px] print:text-[10pt] font-mono font-semibold text-[#176B70] break-all leading-tight block">
                  {verificationCode}
                </span>
              </div>
            </div>

            {/* Center: Authorized Signatory */}
            <div className="text-center space-y-0.5 pb-0.5">
              <div
                className="mx-auto w-24 sm:w-36 print:w-44 border-b border-[#123B49]/50 pb-0.5 text-[10px] sm:text-xs print:text-[12pt] font-bold italic text-[#123B49]"
                style={{ fontFamily: "Georgia, 'Times New Roman', Times, serif" }}
              >
                YSM Infotech
              </div>
              <span className="block text-[7.5px] sm:text-[8px] print:text-[8.5pt] font-mono uppercase tracking-wider text-[#526A73] pt-0.5">
                Authorized Signatory
              </span>
              <span className="block text-[7px] sm:text-[8px] print:text-[8.5pt] text-[#526A73]">
                Academic &amp; Certification Office
              </span>
            </div>

            {/* Right: QR Code & Verification URL */}
            <div className="flex flex-col items-end justify-end gap-0.5 text-right">
              <div className="p-0.5 bg-white border border-[#B89A5A]/70 rounded-[2px]">
                <svg
                  viewBox={`0 0 ${qrSize + 2} ${qrSize + 2}`}
                  className="w-10 h-10 sm:w-11 sm:h-11 print:w-[16mm] print:h-[16mm]"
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
                          fill="#123B49"
                        />
                      ) : null
                    )
                  )}
                </svg>
              </div>
              <span className="text-[7px] sm:text-[7.5px] print:text-[8pt] font-mono font-bold uppercase tracking-wider text-[#123B49]">
                {isPreviewDraft ? 'QR Verification' : 'Scan to Verify'}
              </span>
              {isPreviewDraft ? (
                <span className="hidden lg:block print:block text-[7.5px] font-mono text-[#526A73] leading-tight">
                  Verified online on issuance
                </span>
              ) : (
                <a
                  href={verifyUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hidden sm:block text-[7px] print:text-[7.5pt] font-mono text-[#176B70] hover:text-[#123B49] underline break-all max-w-[180px] print:block print:max-w-[68mm] leading-tight"
                >
                  {verifyUrl}
                </a>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
