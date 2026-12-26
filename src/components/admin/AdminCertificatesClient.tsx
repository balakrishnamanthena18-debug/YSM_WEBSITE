'use client';

import React, { useState, useMemo, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useDialog } from '@/components/ui/AppDialogProvider';
import { YsmBrandedCertificate } from '@/components/certificates/YsmBrandedCertificate';
import {
  generateCertificateAction,
  reissueCertificateAction,
  revokeCertificateAction,
  verifyCertificateAction,
} from '@/app/actions/admin';
import type {
  AdminCertificateManualCourse,
  AdminCertificateManualEnrollment,
  AdminCertificateManualStudent,
  AdminCertificateRecord,
  AdminStudentProgressRow,
  CertificateSchemaCapabilities,
} from '@/lib/admin/admin-queries';

interface AdminCertificatesClientProps {
  migrationPending: boolean;
  schemaCapabilities: CertificateSchemaCapabilities;
  certificates: AdminCertificateRecord[];
  eligibleStudents: AdminStudentProgressRow[];
  manualStudents: AdminCertificateManualStudent[];
  manualCourses: AdminCertificateManualCourse[];
  manualEnrollments: AdminCertificateManualEnrollment[];
}

type VerifyState =
  | { kind: 'idle' }
  | { kind: 'valid'; message: string }
  | { kind: 'revoked'; message: string }
  | { kind: 'not_found'; message: string };

function getIssuanceModeBadgeClass(mode: 'AUTOMATIC' | 'MANUAL' | 'LEGACY') {
  if (mode === 'AUTOMATIC') return 'bg-teal-50 text-[#106A64] border-teal-200';
  if (mode === 'MANUAL') return 'bg-slate-100 text-[#102B46] border-slate-200';
  return 'bg-amber-50 text-amber-800 border-amber-200';
}

export function AdminCertificatesClient({
  migrationPending,
  schemaCapabilities,
  certificates,
  eligibleStudents,
  manualStudents,
  manualCourses,
  manualEnrollments,
}: AdminCertificatesClientProps) {
  const router = useRouter();
  const dialog = useDialog();
  const [search, setSearch] = useState('');
  const [verifyQuery, setVerifyQuery] = useState('');
  const [verifyState, setVerifyState] = useState<VerifyState>({ kind: 'idle' });
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [previewCert, setPreviewCert] = useState<{
    studentName: string;
    courseTitle: string;
    certificateNumber: string;
    verificationCode: string;
    issuedAt: string;
    accreditationBadge: string;
  } | null>(null);

  // Manual Creation Modal State
  const [createOpen, setCreateOpen] = useState(false);
  const [studentFilter, setStudentFilter] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [selectedCourseId, setSelectedCourseId] = useState('');
  const [overrideReason, setOverrideReason] = useState('');
  const [showCreatePreview, setShowCreatePreview] = useState(false);

  const [isPending, startTransition] = useTransition();
  const [isVerifying, startVerifyTransition] = useTransition();

  const { certificatesTableReady, lifecycleColumnsReady } = schemaCapabilities;

  // Real database summary metrics
  const metrics = useMemo(() => {
    const totalIssued = certificates.filter((c) => c.status === 'issued').length;
    const totalRevoked = certificates.filter((c) => c.status === 'revoked').length;
    const totalLegacy = certificates.filter(
      (c) => (c.issuanceMode || 'LEGACY') === 'LEGACY'
    ).length;
    return {
      totalIssued,
      eligibleCount: eligibleStudents.length,
      totalRevoked,
      totalLegacy,
    };
  }, [certificates, eligibleStudents]);

  const activeIssuedKeys = useMemo(
    () =>
      new Set(
        certificates
          .filter((c) => c.status === 'issued')
          .map((c) => `${c.studentId}:${c.courseId}`)
      ),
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

  const filteredManualStudents = useMemo(() => {
    const q = studentFilter.trim().toLowerCase();
    if (!q) return manualStudents.slice(0, 50);
    return manualStudents
      .filter((s) => s.name.toLowerCase().includes(q) || s.email.toLowerCase().includes(q))
      .slice(0, 50);
  }, [manualStudents, studentFilter]);

  const selectedStudent = useMemo(
    () => manualStudents.find((s) => s.id === selectedStudentId) || null,
    [manualStudents, selectedStudentId]
  );

  const selectedCourse = useMemo(
    () => manualCourses.find((c) => c.id === selectedCourseId) || null,
    [manualCourses, selectedCourseId]
  );

  const selectedEnrollment = useMemo(() => {
    if (!selectedStudentId || !selectedCourseId) return null;
    return (
      manualEnrollments.find(
        (e) => e.studentId === selectedStudentId && e.courseId === selectedCourseId
      ) || null
    );
  }, [manualEnrollments, selectedStudentId, selectedCourseId]);

  const manualEligibility = useMemo(() => {
    if (!selectedStudent || !selectedCourse) {
      return { canIssue: false, needsOverrideReason: false, label: 'Select a student and course.' };
    }
    if (!selectedCourse.certificateEligible) {
      return {
        canIssue: false,
        needsOverrideReason: false,
        label: 'Course is not marked certificate-eligible.',
      };
    }
    if (!selectedEnrollment) {
      return {
        canIssue: false,
        needsOverrideReason: false,
        label: 'Student has no enrollment for this course.',
      };
    }
    if (selectedEnrollment.status !== 'active' && selectedEnrollment.status !== 'completed') {
      return {
        canIssue: false,
        needsOverrideReason: false,
        label: `Enrollment status is "${selectedEnrollment.status}" — issuance blocked.`,
      };
    }
    if (
      selectedEnrollment.expiresAt &&
      new Date(selectedEnrollment.expiresAt).getTime() <= Date.now()
    ) {
      return {
        canIssue: false,
        needsOverrideReason: false,
        label: 'Enrollment is expired — issuance blocked.',
      };
    }
    if (activeIssuedKeys.has(`${selectedStudent.id}:${selectedCourse.id}`)) {
      return {
        canIssue: false,
        needsOverrideReason: false,
        label: 'An active certificate is already issued for this student and course.',
      };
    }
    const completed =
      selectedEnrollment.isCompleted || selectedEnrollment.progressPercentage >= 100;
    if (!completed) {
      return {
        canIssue: true,
        needsOverrideReason: true,
        label: `Course progress is ${selectedEnrollment.progressPercentage}%. Manual override reason required.`,
      };
    }
    return {
      canIssue: true,
      needsOverrideReason: false,
      label: 'Eligible (100% completion verified with active enrollment).',
    };
  }, [selectedStudent, selectedCourse, selectedEnrollment, activeIssuedKeys]);

  const resetCreateModal = () => {
    setCreateOpen(false);
    setStudentFilter('');
    setSelectedStudentId('');
    setSelectedCourseId('');
    setOverrideReason('');
    setShowCreatePreview(false);
  };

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

  const handleManualCreateConfirm = () => {
    if (!selectedStudent || !selectedCourse || !manualEligibility.canIssue) return;
    if (manualEligibility.needsOverrideReason && overrideReason.trim().length < 5) {
      setFeedback({
        type: 'err',
        text: 'Manual override reason (at least 5 characters) is required.',
      });
      return;
    }

    startTransition(async () => {
      setFeedback(null);
      const res = await generateCertificateAction(selectedStudent.id, selectedCourse.id, {
        manualOverrideReason: overrideReason.trim() || undefined,
      });
      if (res.success) {
        setFeedback({
          type: 'ok',
          text: `Manual certificate ${res.certificateNumber} issued to ${selectedStudent.name}.`,
        });
        resetCreateModal();
        router.refresh();
      } else {
        setFeedback({ type: 'err', text: res.error || 'Could not issue manual certificate.' });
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

  const handleReissue = async (cert: AdminCertificateRecord) => {
    if (!lifecycleColumnsReady) return;
    const reason = await dialog.prompt({
      title: 'Reissue Revoked Certificate',
      message: `Reissuing creates a new active certificate for ${cert.studentName} (${cert.courseTitle}) while preserving revoked record ${cert.certificateNumber}. Enter reissue reason:`,
      placeholder: 'e.g., Administrative correction or re-verification approved',
      required: true,
      minLength: 3,
      confirmLabel: 'Reissue Certificate',
      cancelLabel: 'Cancel',
    });
    if (!reason) return;
    startTransition(async () => {
      setFeedback(null);
      const res = await reissueCertificateAction(cert.id, reason);
      if (res.success) {
        setFeedback({
          type: 'ok',
          text: `Certificate reissued as ${res.certificateNumber}. Previous revoked record preserved.`,
        });
        router.refresh();
      } else {
        setFeedback({ type: 'err', text: res.error || 'Reissue failed.' });
      }
    });
  };

  const handleVerify = (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifyQuery.trim()) return;
    startVerifyTransition(async () => {
      setVerifyState({ kind: 'idle' });
      const res = await verifyCertificateAction(verifyQuery);
      if (res.success && res.record) {
        const rec = res.record as {
          certificate_number: string;
          student_name: string;
          course_title: string;
          status: string;
        };
        const label = `${rec.certificate_number} — ${rec.student_name} (${rec.course_title})`;
        if (rec.status === 'revoked') {
          setVerifyState({ kind: 'revoked', message: `Revoked: ${label}` });
        } else {
          setVerifyState({ kind: 'valid', message: `Valid: ${label}` });
        }
      } else {
        setVerifyState({
          kind: 'not_found',
          message: res.error || 'No matching certificate found in registry.',
        });
      }
    });
  };

  return (
    <div className={`space-y-6 max-w-full ${previewCert ? 'print:[&>*:not(:last-child)]:hidden' : ''}`}>
      {/* Compact Migration Status Banner */}
      {migrationPending && (
        <div
          role="status"
          className="rounded-xl bg-amber-50/90 border border-amber-200 px-4 py-3 text-xs text-amber-950 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
        >
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-[#102B46]">Certificate Lifecycle Migration</span>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase bg-amber-100 text-amber-900 border border-amber-300">
                Pending owner approval
              </span>
            </div>
            <p className="text-amber-900 leading-relaxed">
              This view currently uses legacy eligibility based on{' '}
              <code className="font-mono text-[11px]">public.course_progress</code>. Automatic
              issuance on completion, enrollment linkage, and post-revocation reissue require
              applying{' '}
              <code className="font-mono text-[11px] font-semibold">
                {!certificatesTableReady
                  ? '20261224000000_admin_certificates_and_announcements.sql & 20261225000001_certificate_lifecycle_hardening.sql'
                  : '20261225000001_certificate_lifecycle_hardening.sql'}
              </code>
              .
            </p>
          </div>
        </div>
      )}

      {feedback && (
        <div
          role="alert"
          className={`px-4 py-3 rounded-xl text-xs font-medium border ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
              : 'bg-rose-50 text-rose-900 border-rose-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Header Action Bar + Summary Metrics */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <p className="text-xs text-[#475569]">
          {lifecycleColumnsReady
            ? 'Automatic certificates issue upon 100% verified completion. Authorized admins can also create, preview, revoke, or reissue certificates.'
            : 'Legacy certificate registry active. Existing records and verification remain available while lifecycle enhancements await owner approval.'}
        </p>
        <button
          type="button"
          disabled={!lifecycleColumnsReady}
          title={
            lifecycleColumnsReady
              ? 'Create a manual certificate'
              : 'Manual lifecycle creation requires pending migration approval'
          }
          onClick={() => setCreateOpen(true)}
          className="shrink-0 inline-flex items-center justify-center px-4 py-2.5 rounded-xl bg-[#102B46] hover:bg-[#173A5E] text-white text-xs font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#176B68]"
        >
          + Create Certificate
        </button>
      </div>

      {/* Compact Summary Row (Real DB Counts) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-4">
          <span className="block text-[10px] font-mono font-bold uppercase tracking-wider text-[#475569]">
            Issued Certificates
          </span>
          <span className="mt-1 block text-2xl font-bold text-[#102B46] tabular-nums">
            {metrics.totalIssued}
          </span>
        </div>
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-4">
          <span className="block text-[10px] font-mono font-bold uppercase tracking-wider text-[#475569]">
            Eligible Students
          </span>
          <span className="mt-1 block text-2xl font-bold text-[#168C83] tabular-nums">
            {metrics.eligibleCount}
          </span>
        </div>
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-4">
          <span className="block text-[10px] font-mono font-bold uppercase tracking-wider text-[#475569]">
            Revoked Certificates
          </span>
          <span className="mt-1 block text-2xl font-bold text-rose-700 tabular-nums">
            {metrics.totalRevoked}
          </span>
        </div>
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-4">
          <span className="block text-[10px] font-mono font-bold uppercase tracking-wider text-[#475569]">
            Legacy Certificates
          </span>
          <span className="mt-1 block text-2xl font-bold text-amber-800 tabular-nums">
            {metrics.totalLegacy}
          </span>
        </div>
      </div>

      {/* Aligned Search & Verification Panels */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
        <div className="bg-white p-4 rounded-xl border border-[#E2E8F0] flex flex-col justify-between gap-2">
          <div>
            <label
              htmlFor="admin-cert-search"
              className="block text-[11px] font-mono uppercase text-[#475569] mb-1.5 font-bold"
            >
              Search Registry &amp; Eligible Students
            </label>
            <input
              id="admin-cert-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by student name, email, course, or certificate #..."
              className="w-full h-10 px-3.5 rounded-lg border border-[#CBD5E1] text-xs text-[#172B3A] placeholder:text-[#64748B] focus:outline-none focus:border-[#176B68]"
            />
          </div>
          <p className="text-[11px] text-[#64748B]">
            Showing {filteredCerts.length} registry record{filteredCerts.length === 1 ? '' : 's'} and{' '}
            {filteredEligible.length} eligible student{filteredEligible.length === 1 ? '' : 's'}.
          </p>
        </div>

        <form
          onSubmit={handleVerify}
          className="bg-white p-4 rounded-xl border border-[#E2E8F0] flex flex-col justify-between gap-2"
        >
          <div>
            <label
              htmlFor="admin-cert-verify"
              className="block text-[11px] font-mono uppercase text-[#475569] mb-1.5 font-bold"
            >
              Verify Certificate Authenticity
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="admin-cert-verify"
                type="text"
                value={verifyQuery}
                onChange={(e) => setVerifyQuery(e.target.value)}
                placeholder="Enter YSM-CERT-... or verification code"
                className="flex-1 h-10 px-3.5 rounded-lg border border-[#CBD5E1] text-xs font-mono text-[#172B3A] placeholder:text-[#64748B] focus:outline-none focus:border-[#176B68]"
              />
              <button
                type="submit"
                disabled={isVerifying || !certificatesTableReady}
                className="px-4 h-10 rounded-lg bg-[#176B68] hover:bg-[#104E4D] text-white text-xs font-bold cursor-pointer disabled:opacity-50 transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#176B68]"
              >
                {isVerifying ? 'Verifying...' : 'Verify'}
              </button>
            </div>
          </div>

          {verifyState.kind === 'idle' ? (
            <p className="text-[11px] text-[#64748B]">
              Lookup existing issued or revoked credentials by certificate number or code.
            </p>
          ) : (
            <p
              className={`text-xs font-medium px-2.5 py-1.5 rounded-lg border ${
                verifyState.kind === 'valid'
                  ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                  : verifyState.kind === 'revoked'
                    ? 'bg-rose-50 text-rose-900 border-rose-200'
                    : 'bg-slate-50 text-[#475569] border-[#E2E8F0]'
              }`}
            >
              {verifyState.message}
            </p>
          )}
        </form>
      </div>

      {/* Eligible Students (100% Completed) */}
      <div className="rounded-xl bg-white border border-[#E2E8F0] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between">
          <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-[#102B46]">
            Eligible Completed Students ({filteredEligible.length})
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#E2E8F0] text-[#475569] font-mono text-[10px] uppercase bg-[#F8FAFC]/60">
                <th className="py-3 px-4">Student</th>
                <th className="py-3 px-4">Course</th>
                <th className="py-3 px-4">Completion</th>
                <th className="py-3 px-4">Eligibility</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {filteredEligible.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 px-4 text-center text-[#475569]">
                    {search.trim()
                      ? 'No eligible students match your current search filter.'
                      : 'No students have reached 100% course completion yet. Students appear here once all required lessons are completed.'}
                  </td>
                </tr>
              ) : (
                filteredEligible.map((row) => {
                  const alreadyIssued = activeIssuedKeys.has(`${row.studentId}:${row.courseId}`);
                  return (
                    <tr key={row.id} className="hover:bg-[#F8FAFC] transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-[#172B3A]">{row.studentName}</div>
                        <div className="text-[#475569]">{row.studentEmail}</div>
                      </td>
                      <td className="py-3 px-4 font-medium text-[#172B3A]">{row.courseTitle}</td>
                      <td className="py-3 px-4 font-mono font-bold text-emerald-700 tabular-nums">
                        {row.progressPercentage}%
                      </td>
                      <td className="py-3 px-4">
                        {alreadyIssued ? (
                          <span className="inline-flex px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-teal-50 text-[#106A64] border border-teal-200">
                            Issued
                          </span>
                        ) : (
                          <span className="inline-flex px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                            100% Eligible
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {alreadyIssued ? (
                          <span className="text-[#475569] font-medium">Completed</span>
                        ) : (
                          <button
                            type="button"
                            disabled={isPending || !lifecycleColumnsReady}
                            title={
                              lifecycleColumnsReady
                                ? 'Issue certificate'
                                : 'Requires pending lifecycle migration approval'
                            }
                            onClick={() => handleGenerate(row)}
                            className="px-3 py-1.5 rounded-lg bg-[#176B68] hover:bg-[#104E4D] text-white font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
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
      </div>

      {/* Issued Certificates Registry */}
      <div className="rounded-xl bg-white border border-[#E2E8F0] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E2E8F0] bg-[#F8FAFC] flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-[#102B46]">
            Issued Certificates Registry ({filteredCerts.length})
          </h2>
          {certificatesTableReady && !lifecycleColumnsReady && (
            <span className="text-[11px] text-amber-800 font-medium">
              Reissue unavailable until lifecycle migration is approved.
            </span>
          )}
        </div>

        {/* Desktop & Tablet Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#E2E8F0] text-[#475569] font-mono text-[10px] uppercase bg-[#F8FAFC]/60">
                <th className="py-3 px-4">Certificate #</th>
                <th className="py-3 px-4">Student</th>
                <th className="py-3 px-4">Course</th>
                <th className="py-3 px-4">Mode</th>
                <th className="py-3 px-4">Issue Date</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {filteredCerts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 px-4 text-center text-[#475569]">
                    {search.trim()
                      ? 'No certificates match your search query.'
                      : 'No certificates recorded in the registry.'}
                  </td>
                </tr>
              ) : (
                filteredCerts.map((cert) => {
                  const mode = cert.issuanceMode || 'LEGACY';
                  const canReissue =
                    cert.status === 'revoked' &&
                    !activeIssuedKeys.has(`${cert.studentId}:${cert.courseId}`);
                  return (
                    <tr key={cert.id} className="hover:bg-[#F8FAFC] transition-colors">
                      <td className="py-3 px-4 font-mono font-bold text-[#176B68]">
                        <div>{cert.certificateNumber}</div>
                        <div className="text-[10px] text-[#64748B] font-normal">
                          Code: {cert.verificationCode}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-[#172B3A]">{cert.studentName}</div>
                        <div className="text-[#475569]">{cert.studentEmail}</div>
                      </td>
                      <td className="py-3 px-4 font-medium text-[#172B3A]">{cert.courseTitle}</td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-md border font-mono text-[10px] font-semibold ${getIssuanceModeBadgeClass(
                            mode
                          )}`}
                        >
                          {mode}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-[#475569] whitespace-nowrap">
                        {new Date(cert.issuedAt).toLocaleDateString('en-IN')}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold capitalize ${
                            cert.status === 'issued'
                              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                              : 'bg-rose-50 text-rose-800 border border-rose-200'
                          }`}
                        >
                          {cert.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewCert({
                              studentName: cert.studentName,
                              courseTitle: cert.courseTitle,
                              certificateNumber: cert.certificateNumber,
                              verificationCode: cert.verificationCode,
                              issuedAt: cert.issuedAt,
                              accreditationBadge: cert.accreditationBadge,
                            })
                          }
                          className="px-2.5 py-1 rounded-lg border border-[#CBD5E1] font-semibold text-[#102B46] hover:bg-[#F1F5F9] cursor-pointer"
                        >
                          PDF / View
                        </button>
                        {cert.status === 'issued' ? (
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => handleRevoke(cert)}
                            className="px-2.5 py-1 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 font-semibold cursor-pointer"
                          >
                            Revoke
                          </button>
                        ) : (
                          canReissue && (
                            <button
                              type="button"
                              disabled={isPending || !lifecycleColumnsReady}
                              title={
                                lifecycleColumnsReady
                                  ? 'Reissue revoked certificate'
                                  : 'Reissue requires pending lifecycle migration approval'
                              }
                              onClick={() => handleReissue(cert)}
                              className="px-2.5 py-1 rounded-lg border border-[#176B68]/40 text-[#176B68] hover:bg-teal-50 font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                            >
                              Reissue
                            </button>
                          )
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Stacked Cards (No Horizontal Overflow) */}
        <div className="md:hidden divide-y divide-[#E2E8F0]">
          {filteredCerts.length === 0 ? (
            <div className="py-8 px-4 text-center text-xs text-[#475569]">
              {search.trim()
                ? 'No certificates match your search query.'
                : 'No certificates recorded in the registry.'}
            </div>
          ) : (
            filteredCerts.map((cert) => {
              const mode = cert.issuanceMode || 'LEGACY';
              const canReissue =
                cert.status === 'revoked' &&
                !activeIssuedKeys.has(`${cert.studentId}:${cert.courseId}`);
              return (
                <div key={cert.id} className="p-4 space-y-3 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono font-bold text-[#176B68] break-all">
                        {cert.certificateNumber}
                      </div>
                      <div className="font-semibold text-[#172B3A] mt-0.5">{cert.studentName}</div>
                      <div className="text-[#475569] truncate">{cert.studentEmail}</div>
                    </div>
                    <span
                      className={`shrink-0 px-2 py-0.5 rounded-full text-[10.5px] font-semibold capitalize ${
                        cert.status === 'issued'
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : 'bg-rose-50 text-rose-800 border border-rose-200'
                      }`}
                    >
                      {cert.status}
                    </span>
                  </div>

                  <div className="text-[#172B3A] font-medium">{cert.courseTitle}</div>

                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#475569]">
                    <span
                      className={`px-2 py-0.5 rounded-md border font-mono text-[10px] font-semibold ${getIssuanceModeBadgeClass(
                        mode
                      )}`}
                    >
                      {mode}
                    </span>
                    <span>Issued {new Date(cert.issuedAt).toLocaleDateString('en-IN')}</span>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewCert({
                          studentName: cert.studentName,
                          courseTitle: cert.courseTitle,
                          certificateNumber: cert.certificateNumber,
                          verificationCode: cert.verificationCode,
                          issuedAt: cert.issuedAt,
                          accreditationBadge: cert.accreditationBadge,
                        })
                      }
                      className="px-3 py-1.5 rounded-lg border border-[#CBD5E1] font-semibold text-[#102B46]"
                    >
                      PDF / View
                    </button>
                    {cert.status === 'issued' ? (
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => handleRevoke(cert)}
                        className="px-3 py-1.5 rounded-lg border border-rose-200 text-rose-700 font-semibold"
                      >
                        Revoke
                      </button>
                    ) : (
                      canReissue && (
                        <button
                          type="button"
                          disabled={isPending || !lifecycleColumnsReady}
                          onClick={() => handleReissue(cert)}
                          className="px-3 py-1.5 rounded-lg border border-[#176B68]/40 text-[#176B68] font-semibold disabled:opacity-45"
                        >
                          Reissue
                        </button>
                      )
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Admin Manual Certificate Creation Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#E2E8F0] max-w-2xl w-full p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-3">
              <div>
                <h2 className="text-base font-bold text-[#102B46]">Create Manual Certificate</h2>
                <p className="text-xs text-[#475569]">
                  Select a student and course, verify enrollment eligibility, and preview before issuing.
                </p>
              </div>
              <button
                type="button"
                onClick={resetCreateModal}
                className="text-xs font-semibold text-[#475569] hover:text-[#102B46] cursor-pointer"
              >
                Close
              </button>
            </div>

            {!showCreatePreview ? (
              <div className="space-y-4 text-xs">
                <div>
                  <label
                    htmlFor="manual-cert-student-search"
                    className="block font-mono uppercase text-[10px] text-[#475569] font-bold mb-1"
                  >
                    1. Search &amp; Select Student
                  </label>
                  <input
                    id="manual-cert-student-search"
                    type="search"
                    value={studentFilter}
                    onChange={(e) => setStudentFilter(e.target.value)}
                    placeholder="Type student name or email..."
                    className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] mb-2"
                  />
                  <select
                    aria-label="Select Student"
                    value={selectedStudentId}
                    onChange={(e) => setSelectedStudentId(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white"
                  >
                    <option value="">-- Select Student --</option>
                    {filteredManualStudents.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.email})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="manual-cert-course"
                    className="block font-mono uppercase text-[10px] text-[#475569] font-bold mb-1"
                  >
                    2. Select Course
                  </label>
                  <select
                    id="manual-cert-course"
                    value={selectedCourseId}
                    onChange={(e) => setSelectedCourseId(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white"
                  >
                    <option value="">-- Select Course --</option>
                    {manualCourses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title} {c.certificateEligible ? '' : '(Not Eligible)'}
                      </option>
                    ))}
                  </select>
                </div>

                <div
                  className={`p-3 rounded-xl border text-xs ${
                    manualEligibility.canIssue
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-slate-50 border-slate-200 text-[#475569]'
                  }`}
                >
                  <div className="font-bold mb-0.5">Enrollment &amp; Eligibility Status</div>
                  <div>{manualEligibility.label}</div>
                </div>

                {manualEligibility.canIssue && manualEligibility.needsOverrideReason && (
                  <div>
                    <label
                      htmlFor="manual-cert-override"
                      className="block font-mono uppercase text-[10px] text-[#475569] font-bold mb-1"
                    >
                      Manual Override Reason (Required)
                    </label>
                    <textarea
                      id="manual-cert-override"
                      rows={3}
                      value={overrideReason}
                      onChange={(e) => setOverrideReason(e.target.value)}
                      placeholder="Explain why this certificate is being issued before 100% online lesson completion..."
                      className="w-full p-3 rounded-lg border border-[#CBD5E1] text-xs"
                    />
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={resetCreateModal}
                    className="px-4 py-2 rounded-lg border border-[#CBD5E1] font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={
                      !manualEligibility.canIssue ||
                      (manualEligibility.needsOverrideReason && overrideReason.trim().length < 5)
                    }
                    onClick={() => setShowCreatePreview(true)}
                    className="px-4 py-2 rounded-lg bg-[#176B68] text-white font-bold cursor-pointer disabled:opacity-50"
                  >
                    Preview Certificate
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <YsmBrandedCertificate
                  studentName={selectedStudent?.name || 'Student Name'}
                  courseTitle={selectedCourse?.title || 'Course Title'}
                  certificateNumber="YSM-CERT-PREVIEW"
                  verificationCode="PREVIEW"
                  issuedAt={new Date().toISOString()}
                  isPreviewDraft
                />
                {overrideReason.trim() && (
                  <div className="text-[11px] text-[#475569] bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-3 py-2">
                    <strong>Override Note:</strong> {overrideReason.trim()}
                  </div>
                )}

                <div className="flex justify-end gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setShowCreatePreview(false)}
                    className="px-4 py-2 rounded-lg border border-[#CBD5E1] font-semibold cursor-pointer"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={handleManualCreateConfirm}
                    className="px-4 py-2 rounded-lg bg-[#102B46] text-white font-bold cursor-pointer disabled:opacity-50"
                  >
                    {isPending ? 'Issuing...' : 'Confirm & Issue Certificate'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Printable A4 Landscape PDF Certificate Modal */}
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
            <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
              <p className="text-[11px] text-[#475569]">
                Select <strong>Save as PDF</strong> with <strong>Landscape</strong> orientation and{' '}
                <strong>Background graphics</strong> enabled.
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setPreviewCert(null)}
                  className="px-4 py-2 rounded-lg border border-[#CBD5E1] text-xs font-semibold cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-4 py-2 rounded-lg bg-[#168C83] text-white text-xs font-bold cursor-pointer"
                >
                  Save A4 PDF / Print
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
