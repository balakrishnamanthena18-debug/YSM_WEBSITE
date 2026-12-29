'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import type { Certificate } from '@/lib/db/schema';
import type { StudentCourseLifecycleRecord } from '@/lib/learning/course-lifecycle';
import { YsmBrandedCertificate } from '@/components/certificates/YsmBrandedCertificate';

interface StudentCertificatesClientProps {
  certificates: Certificate[];
  pendingCertificates?: StudentCourseLifecycleRecord[];
}

export function StudentCertificatesClient({
  certificates,
  pendingCertificates = [],
}: StudentCertificatesClientProps) {
  const [previewCert, setPreviewCert] = useState<Certificate | null>(null);

  const handlePrintPdf = (cert: Certificate) => {
    setPreviewCert(cert);
    setTimeout(() => {
      if (typeof window !== 'undefined') window.print();
    }, 120);
  };

  if (certificates.length === 0 && pendingCertificates.length === 0) {
    return (
      <div className="max-w-md mx-auto bg-white rounded-3xl border border-[#D7E7ED] p-10 text-center shadow-xs">
        <div className="w-16 h-16 rounded-2xl bg-[#E6F4F8] text-[#094860] flex items-center justify-center mx-auto mb-4">
          <svg className="w-8 h-8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
            <circle cx="12" cy="8" r="7" />
            <polyline points="8.21 13.89 7 23 12 20 17 23 15.79 13.88" />
          </svg>
        </div>
        <h2 className="text-lg font-bold text-[#082734] mb-1">No certificates issued yet</h2>
        <p className="text-xs text-[#4C6670] mb-6 leading-relaxed">
          Complete 100% of your required course lessons to qualify for your verified certificate.
        </p>
        <Link
          href="/learning/my-courses"
          className="inline-flex items-center justify-center py-2.5 px-6 rounded-xl font-bold text-xs bg-[#094860] text-white hover:bg-[#073649]"
        >
          Continue Course Learning
        </Link>
      </div>
    );
  }

  return (
    <>
      {pendingCertificates.length > 0 && (
        <div className="max-w-4xl mx-auto mb-8 space-y-3 print:hidden">
          {pendingCertificates.map((item) => (
            <div
              key={item.courseId}
              className="rounded-2xl bg-amber-50/90 border border-amber-200 p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 text-left"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-[#082734]">{item.courseTitle}</span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase bg-emerald-50 text-emerald-800 border border-emerald-200">
                    100% Completed ({item.lifecycle.completedRequiredLessons}/
                    {item.lifecycle.totalRequiredLessons})
                  </span>
                </div>
                <p className="text-xs text-amber-900 leading-relaxed">
                  {item.lifecycle.pendingReason ||
                    'Course completed — certificate issuance is awaiting administrator configuration.'}
                </p>
              </div>
              <Link
                href={`/learning/courses/${item.courseId}`}
                className="shrink-0 inline-flex items-center justify-center px-4 py-2 rounded-xl text-xs font-bold bg-white border border-amber-300 text-[#082734] hover:bg-amber-100/60 transition-colors"
              >
                View Completed Course
              </Link>
            </div>
          ))}
        </div>
      )}

      <div className={`max-w-4xl mx-auto space-y-8 ${previewCert ? 'print:hidden' : ''}`}>
        {certificates.map((cert) => (
          <div
            key={cert.id}
            className="bg-white rounded-2xl border border-[#E2E8F0] p-4 sm:p-6 shadow-sm space-y-4 print:border-0 print:p-0 print:shadow-none"
          >
            <YsmBrandedCertificate
              studentName={cert.studentName}
              courseTitle={cert.courseTitle}
              certificateNumber={cert.certificateNumber}
              verificationCode={cert.verificationCode}
              issuedAt={cert.issuedAt}
              accreditationBadge={cert.accreditationBadge}
            />

            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2 border-t border-[#E2E8F0] text-xs text-[#475569] print:hidden">
              <div>
                <span className="font-mono font-semibold text-[#082734]">
                  {cert.certificateNumber}
                </span>
                <span className="mx-2 text-[#CBD5E1]">|</span>
                <span>
                  Issued{' '}
                  {new Date(cert.issuedAt).toLocaleDateString('en-IN', {
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric',
                  })}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href={`/verify?code=${encodeURIComponent(cert.certificateNumber)}`}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold border border-[#CBD5E1] text-[#082734] hover:bg-[#F8FAFC] transition-colors"
                >
                  Verify Credential
                </Link>
                <button
                  type="button"
                  onClick={() => setPreviewCert(cert)}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold border border-[#CBD5E1] text-[#082734] hover:bg-[#F8FAFC] transition-colors cursor-pointer"
                >
                  Preview A4
                </button>
                <button
                  type="button"
                  onClick={() => handlePrintPdf(cert)}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-[#094860] text-white hover:bg-[#073649] transition-colors cursor-pointer"
                >
                  Download A4 PDF / Print
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Dedicated A4 Landscape Preview & Print Modal */}
      {previewCert && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-3 sm:p-6 overflow-y-auto print:static print:bg-transparent print:p-0 print:overflow-visible">
          <div className="bg-white rounded-2xl max-w-5xl w-full p-4 sm:p-6 space-y-4 print:max-w-none print:w-[297mm] print:p-0 print:rounded-none">
            <YsmBrandedCertificate
              studentName={previewCert.studentName}
              courseTitle={previewCert.courseTitle}
              certificateNumber={previewCert.certificateNumber}
              verificationCode={previewCert.verificationCode}
              issuedAt={previewCert.issuedAt}
              accreditationBadge={previewCert.accreditationBadge}
            />
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 print:hidden">
              <p className="text-[11px] text-[#475569]">
                Tip: In your browser print dialog, select <strong>Save as PDF</strong> with{' '}
                <strong>Landscape</strong> orientation and <strong>Background graphics</strong> enabled.
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPreviewCert(null)}
                  className="px-4 py-2 rounded-xl border border-[#CBD5E1] text-xs font-semibold text-[#082734] cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (typeof window !== 'undefined') window.print();
                  }}
                  className="px-4 py-2 rounded-xl bg-[#094860] text-white text-xs font-bold hover:bg-[#073649] cursor-pointer"
                >
                  Save A4 PDF / Print
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
