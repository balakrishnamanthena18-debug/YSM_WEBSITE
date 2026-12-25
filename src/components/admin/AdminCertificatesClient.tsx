'use client';

import React, { useState, useMemo, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useDialog } from '@/components/ui/AppDialogProvider';
import {
  generateCertificateAction,
  revokeCertificateAction,
  verifyCertificateAction,
} from '@/app/actions/admin';
import type {
  AdminCertificateRecord,
  AdminStudentProgressRow,
} from '@/lib/admin/admin-queries';

interface AdminCertificatesClientProps {
  migrationPending: boolean;
  certificates: AdminCertificateRecord[];
  eligibleStudents: AdminStudentProgressRow[];
}

export function AdminCertificatesClient({
  migrationPending,
  certificates,
  eligibleStudents,
}: AdminCertificatesClientProps) {
  const router = useRouter();
  const dialog = useDialog();
  const [search, setSearch] = useState('');
  const [verifyQuery, setVerifyQuery] = useState('');
  const [verifyResult, setVerifyResult] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [previewCert, setPreviewCert] = useState<{
    studentName: string;
    courseTitle: string;
    certificateNumber: string;
    verificationCode: string;
    issuedAt: string;
  } | null>(null);
  const [isPending, startTransition] = useTransition();

  const issuedKeys = useMemo(
    () => new Set(certificates.map((c) => `${c.studentEmail}:${c.courseId}`)),
    [certificates]
  );

  const filteredCerts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return certificates;
    return certificates.filter(
      (c) =>
        c.studentName.toLowerCase().includes(q) ||
        c.studentEmail.toLowerCase().includes(q) ||
        c.courseTitle.toLowerCase().includes(q) ||
        c.certificateNumber.toLowerCase().includes(q)
    );
  }, [certificates, search]);

  const filteredEligible = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return eligibleStudents;
    return eligibleStudents.filter(
      (s) =>
        s.studentName.toLowerCase().includes(q) ||
        s.studentEmail.toLowerCase().includes(q) ||
        s.courseTitle.toLowerCase().includes(q)
    );
  }, [eligibleStudents, search]);

  const handleGenerate = (row: AdminStudentProgressRow) => {
    startTransition(async () => {
      setFeedback(null);
      const res = await generateCertificateAction(row.studentId, row.courseId);
      if (res.success) {
        setFeedback({ type: 'ok', text: `Certificate ${res.certificateNumber} issued.` });
        router.refresh();
      } else {
        setFeedback({ type: 'err', text: res.error || 'Could not generate certificate.' });
      }
    });
  };

  const handleRevoke = async (cert: AdminCertificateRecord) => {
    const reason = await dialog.prompt({
      title: 'Revoke Certificate',
      message: `Enter a revocation reason for certificate ${cert.certificateNumber}:`,
      placeholder: 'e.g., Issued in error or academic policy violation',
      required: true,
      minLength: 3,
      confirmLabel: 'Revoke Certificate',
      cancelLabel: 'Cancel',
      tone: 'danger',
    });
    if (!reason) return;
    startTransition(async () => {
      setFeedback(null);
      const res = await revokeCertificateAction(cert.id, reason);
      if (res.success) {
        setFeedback({ type: 'ok', text: `Certificate ${cert.certificateNumber} revoked.` });
        router.refresh();
      } else {
        setFeedback({ type: 'err', text: res.error || 'Revocation failed.' });
      }
    });
  };

  const handleVerify = (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifyQuery.trim()) return;
    startTransition(async () => {
      setVerifyResult(null);
      const res = await verifyCertificateAction(verifyQuery);
      if (res.success && res.record) {
        const rec = res.record as {
          certificate_number: string;
          student_name: string;
          course_title: string;
          status: string;
        };
        setVerifyResult(
          `Verified: ${rec.certificate_number} — ${rec.student_name} (${rec.course_title}) [${rec.status.toUpperCase()}]`
        );
      } else {
        setVerifyResult(res.error || 'Certificate not found.');
      }
    });
  };

  return (
    <div className="space-y-6">
      {migrationPending && (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 text-xs text-amber-900 space-y-1">
          <div className="font-bold">
            Persistent Certificate Registry Migration Pending Approval
          </div>
          <p>
            Eligibility is live from <code className="font-mono">public.course_progress</code>. To
            enable persistent certificate issuance, verification, and revocation, apply{' '}
            <code className="font-mono font-semibold">
              supabase/migrations/20261224000000_admin_certificates_and_announcements.sql
            </code>{' '}
            after owner approval.
          </p>
        </div>
      )}

      {feedback && (
        <div
          className={`p-3.5 rounded-xl text-xs border ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-rose-50 text-rose-800 border-rose-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Search & Verify Authenticity Bar */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-[#E3ECEA] shadow-2xs">
          <label className="block text-[11px] font-mono uppercase text-[#586765] mb-1.5 font-bold">
            Search Registry &amp; Eligible Students
          </label>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by student name, email, course, or certificate number..."
            className="w-full h-10 px-3.5 rounded-lg border border-[#E3ECEA] text-xs text-[#111817]"
          />
        </div>

        <form
          onSubmit={handleVerify}
          className="bg-white p-4 rounded-2xl border border-[#E3ECEA] shadow-2xs"
        >
          <label className="block text-[11px] font-mono uppercase text-[#586765] mb-1.5 font-bold">
            Verify Certificate Authenticity
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              value={verifyQuery}
              onChange={(e) => setVerifyQuery(e.target.value)}
              placeholder="Enter YSM-CERT-... or verification code"
              className="flex-1 h-10 px-3.5 rounded-lg border border-[#E3ECEA] text-xs font-mono"
            />
            <button
              type="submit"
              disabled={isPending}
              className="px-4 h-10 rounded-lg bg-[#176B68] hover:bg-[#104E4D] text-white text-xs font-bold cursor-pointer"
            >
              Verify
            </button>
          </div>
          {verifyResult && (
            <p className="text-xs font-medium text-[#111817] mt-2">{verifyResult}</p>
          )}
        </form>
      </div>

      {/* Eligible Students (100% Completed) */}
      <div className="rounded-2xl bg-white border border-[#E3ECEA] shadow-2xs overflow-x-auto">
        <div className="px-5 py-3.5 border-b border-[#E3ECEA] bg-[#F8FAFA] flex items-center justify-between">
          <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-[#111817]">
            Eligible Completed Students ({filteredEligible.length})
          </h2>
        </div>
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[#E3ECEA] text-[#586765] font-mono text-[10px] uppercase">
              <th className="py-3 px-4">Student</th>
              <th className="py-3 px-4">Course</th>
              <th className="py-3 px-4">Completion</th>
              <th className="py-3 px-4 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E3ECEA]">
            {filteredEligible.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-8 text-center text-[#586765]">
                  No students have reached 100% course completion yet.
                </td>
              </tr>
            ) : (
              filteredEligible.map((row) => {
                const alreadyIssued = issuedKeys.has(`${row.studentEmail}:${row.courseId}`);
                return (
                  <tr key={row.id}>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#111817]">{row.studentName}</div>
                      <div className="text-[#586765]">{row.studentEmail}</div>
                    </td>
                    <td className="py-3 px-4 font-medium text-[#111817]">{row.courseTitle}</td>
                    <td className="py-3 px-4 font-mono font-bold text-emerald-700">
                      {row.progressPercentage}%
                    </td>
                    <td className="py-3 px-4 text-right">
                      {alreadyIssued ? (
                        <span className="text-[#176B68] font-semibold">Issued</span>
                      ) : (
                        <button
                          type="button"
                          disabled={isPending || migrationPending}
                          onClick={() => handleGenerate(row)}
                          className="px-3 py-1.5 rounded-lg bg-[#176B68] text-white font-bold cursor-pointer disabled:opacity-50"
                        >
                          Generate Certificate
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Issued Certificates Registry */}
      <div className="rounded-2xl bg-white border border-[#E3ECEA] shadow-2xs overflow-x-auto">
        <div className="px-5 py-3.5 border-b border-[#E3ECEA] bg-[#F8FAFA]">
          <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-[#111817]">
            Issued Certificates Registry ({filteredCerts.length})
          </h2>
        </div>
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[#E3ECEA] text-[#586765] font-mono text-[10px] uppercase">
              <th className="py-3 px-4">Certificate #</th>
              <th className="py-3 px-4">Student</th>
              <th className="py-3 px-4">Course</th>
              <th className="py-3 px-4">Issued</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E3ECEA]">
            {filteredCerts.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-[#586765]">
                  No certificates recorded in the registry.
                </td>
              </tr>
            ) : (
              filteredCerts.map((cert) => (
                <tr key={cert.id}>
                  <td className="py-3 px-4 font-mono font-bold text-[#176B68]">
                    {cert.certificateNumber}
                  </td>
                  <td className="py-3 px-4">
                    <div className="font-semibold text-[#111817]">{cert.studentName}</div>
                    <div className="text-[#586765]">{cert.studentEmail}</div>
                  </td>
                  <td className="py-3 px-4 font-medium text-[#111817]">{cert.courseTitle}</td>
                  <td className="py-3 px-4 text-[#586765]">
                    {new Date(cert.issuedAt).toLocaleDateString('en-IN')}
                  </td>
                  <td className="py-3 px-4">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold ${
                        cert.status === 'issued'
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-rose-50 text-rose-700 border border-rose-200'
                      }`}
                    >
                      {cert.status}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right space-x-2">
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewCert({
                          studentName: cert.studentName,
                          courseTitle: cert.courseTitle,
                          certificateNumber: cert.certificateNumber,
                          verificationCode: cert.verificationCode,
                          issuedAt: cert.issuedAt,
                        })
                      }
                      className="px-2.5 py-1 rounded-lg border border-[#E3ECEA] font-semibold text-[#111817] cursor-pointer"
                    >
                      PDF / View
                    </button>
                    {cert.status === 'issued' && (
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => handleRevoke(cert)}
                        className="px-2.5 py-1 rounded-lg border border-rose-200 text-rose-700 font-semibold cursor-pointer"
                      >
                        Revoke
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Printable PDF Certificate Modal */}
      {previewCert && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border-2 border-[#176B68] max-w-2xl w-full p-8 space-y-6">
            <div className="flex items-center justify-between border-b border-[#E3ECEA] pb-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/images/logo/ysm-brand-logo.png" alt="YSM Infotech" className="h-9 w-auto" />
              <div className="text-right font-mono text-xs text-[#176B68]">
                <div>{previewCert.certificateNumber}</div>
                <div className="text-[10px] text-[#586765]">Code: {previewCert.verificationCode}</div>
              </div>
            </div>
            <div className="text-center space-y-2 py-4">
              <div className="text-xs font-mono uppercase tracking-widest text-[#586765]">
                Certificate of Course Completion
              </div>
              <div className="text-2xl font-extrabold text-[#111817]">{previewCert.studentName}</div>
              <div className="text-xs text-[#586765]">has successfully completed</div>
              <div className="text-xl font-bold text-[#176B68]">{previewCert.courseTitle}</div>
              <div className="text-xs text-[#586765] pt-2">
                Issued on {new Date(previewCert.issuedAt).toLocaleDateString('en-IN')} &bull; ISO 9001:2015 Certified
              </div>
            </div>
            <div className="flex justify-end gap-2 print:hidden">
              <button
                type="button"
                onClick={() => setPreviewCert(null)}
                className="px-4 py-2 rounded-lg border border-[#E3ECEA] text-xs font-semibold cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="px-4 py-2 rounded-lg bg-[#176B68] text-white text-xs font-bold cursor-pointer"
              >
                Print / Save PDF
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
