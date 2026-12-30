'use client';

import React, { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';

const GrantEnrollmentModal = dynamic(
  () =>
    import('@/components/admin/GrantEnrollmentModal').then(
      (mod) => mod.GrantEnrollmentModal
    ),
  {
    ssr: false,
    loading: () => (
      <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl border border-[#E3ECEA] px-6 py-4 text-sm font-semibold text-[#071B1C]">
          Loading enrollment dialog…
        </div>
      </div>
    ),
  }
);
import type {
  GrantEnrollmentBatchOption,
  GrantEnrollmentCourseOption,
} from '@/lib/admin/enrollment-catalog';
import { useDialog } from '@/components/ui/AppDialogProvider';
import {
  addStudentNoteAction,
  bulkEmailStudentsAction,
  deleteStudentNoteAction,
  resetStudentMfaAction,
  revokeStudentActiveSessionAction,
  updateStudentAccountStatusAction,
  updateStudentEnrollmentAction,
} from '@/app/actions/admin-students';
import type { StudentSecuritySummary } from '@/lib/auth/session-mfa-store';
import type { StudentNoteRecord } from '@/lib/admin/student-queries';
import type { Student360EngagementSummary } from '@/lib/admin/engagement-queries';
import type { LifecyclePurchaseStage } from '@/lib/admin/lifecycle-analytics';

interface Student360Data {
  student: {
    id: string;
    name: string;
    email: string;
    phone: string | null;
    isActive: boolean;
    createdAt: string;
    updatedAt: string;
    educationLevel: string | null;
    learningGoal: string | null;
    city: string | null;
    country: string | null;
  };
  enrollments: Array<{
    id: string;
    courseId: string;
    courseTitle: string;
    deliveryType: string;
    source: string;
    status: string;
    enrolledAt: string;
    expiresAt: string | null;
    completionPercentage: number;
  }>;
  courseProgress: Array<{
    id: string;
    courseId: string;
    courseTitle: string;
    completedLessonsCount: number;
    totalLessonsCount: number;
    progressPercentage: number;
    isCompleted: boolean;
    updatedAt: string;
  }>;
  lessonActivity: Array<{
    id: string;
    lessonTitle: string;
    courseTitle: string;
    isCompleted: boolean;
    videoProgressSeconds: number;
    lastWatchedAt: string | null;
  }>;
  orders: Array<{
    id: string;
    orderNumber: string;
    courseTitle: string;
    totalAmount: number;
    status: string;
    razorpayPaymentId: string | null;
    paymentStatus: string | null;
    createdAt: string;
  }>;
  purchaseStage?: LifecyclePurchaseStage;
  paymentAttempts?: Array<{
    id: string;
    orderNumber: string;
    attemptNumber: number;
    status: string;
    razorpayOrderId: string | null;
    razorpayPaymentId: string | null;
    errorCode: string | null;
    errorDescription: string | null;
    createdAt: string;
  }>;
  supportRequests?: Array<{
    id: string;
    referenceCode: string;
    orderNumber: string;
    category: string;
    status: string;
    createdAt: string;
  }>;
  certificates: Array<{
    id: string;
    certificateNumber: string;
    verificationCode: string;
    courseTitle: string;
    status: string;
    issuedAt: string;
  }>;
  auditLogs: Array<{
    id: string;
    action: string;
    entityType: string;
    entityId: string;
    metadata: Record<string, unknown> | null;
    timestamp: string;
  }>;
  notes: StudentNoteRecord[];
  notesPendingMigration: boolean;
  courses: Array<{ id: string; title: string }>;
}

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'enrollments', label: 'Enrollments' },
  { id: 'activity', label: 'Learning Activity' },
  { id: 'payments', label: 'Payments' },
  { id: 'certificates', label: 'Certificates' },
  { id: 'communication', label: 'Communication' },
  { id: 'notes', label: 'Internal Notes' },
  { id: 'audit', label: 'Audit History' },
] as const;

type TabId = (typeof TABS)[number]['id'];

export function Student360Client({
  data,
  engagement,
  securitySummary,
  enrollmentCourses,
  enrollmentBatches,
}: {
  data: Student360Data;
  engagement?: Student360EngagementSummary | null;
  securitySummary?: StudentSecuritySummary | null;
  enrollmentCourses?: GrantEnrollmentCourseOption[];
  enrollmentBatches?: GrantEnrollmentBatchOption[];
}) {
  const router = useRouter();
  const dialog = useDialog();
  const [activeTab, setActiveTab] = useState<TabId>('overview');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  const [grantModalOpen, setGrantModalOpen] = useState(false);
  const modalCourses: GrantEnrollmentCourseOption[] =
    enrollmentCourses ||
    data.courses.map((c) => ({
      id: c.id,
      slug: c.id,
      title: c.title,
      deliveryType: 'RECORDED_SELF_PACED',
      supportsELearning: true,
      supportsLiveTraining: true,
    }));
  const [transferTarget, setTransferTarget] = useState<Record<string, string>>({});
  const [expiryMap, setExpiryMap] = useState<Record<string, string>>({});

  const [emailSubject, setEmailSubject] = useState('');
  const [emailBody, setEmailBody] = useState('');
  const [noteText, setNoteText] = useState('');

  const { student } = data;

  const handleAccountToggle = async () => {
    const nextState = !student.isActive;
    const confirmed = await dialog.confirm({
      title: nextState ? 'Activate Student Account' : 'Suspend Student Account',
      message: nextState
        ? `Activate account for ${student.email}?`
        : `Suspend ${student.email}? Active sessions will be invalidated immediately.`,
      confirmLabel: nextState ? 'Activate Account' : 'Suspend Account',
      cancelLabel: 'Cancel',
      tone: nextState ? 'primary' : 'danger',
    });
    if (!confirmed) {
      return;
    }
    startTransition(async () => {
      setFeedback(null);
      const res = await updateStudentAccountStatusAction(student.id, nextState);
      if (res.success) {
        setFeedback({
          type: 'ok',
          text: nextState ? 'Student account activated.' : 'Student account suspended.',
        });
        router.refresh();
      } else {
        setFeedback({ type: 'err', text: res.error || 'Failed to update account.' });
      }
    });
  };

  const handleEnrollmentStatus = async (
    enrollmentId: string,
    status: 'active' | 'suspended' | 'revoked'
  ) => {
    if (status !== 'active') {
      const confirmed = await dialog.confirm({
        title: 'Update Enrollment Status',
        message: `Change this student's enrollment status to "${status}"?`,
        confirmLabel: `Mark ${status}`,
        cancelLabel: 'Cancel',
        tone: 'danger',
      });
      if (!confirmed) return;
    }
    startTransition(async () => {
      setFeedback(null);
      const res = await updateStudentEnrollmentAction({
        enrollmentId,
        studentId: student.id,
        status,
      });
      if (res.success) {
        setFeedback({ type: 'ok', text: `Enrollment updated to ${status}.` });
        router.refresh();
      } else {
        setFeedback({ type: 'err', text: res.error || 'Failed to update enrollment.' });
      }
    });
  };

  const handleSetExpiry = (enrollmentId: string) => {
    const val = expiryMap[enrollmentId];
    startTransition(async () => {
      setFeedback(null);
      const res = await updateStudentEnrollmentAction({
        enrollmentId,
        studentId: student.id,
        expiresAt: val ? val : null,
      });
      if (res.success) {
        setFeedback({ type: 'ok', text: 'Enrollment expiry updated.' });
        router.refresh();
      } else {
        setFeedback({ type: 'err', text: res.error || 'Failed to update expiry.' });
      }
    });
  };

  const handleTransfer = async (enrollmentId: string) => {
    const target = transferTarget[enrollmentId];
    if (!target) return;
    const confirmed = await dialog.confirm({
      title: 'Transfer Course Enrollment',
      message: 'Transfer this course enrollment to the selected course?',
      confirmLabel: 'Transfer Course',
      cancelLabel: 'Cancel',
      tone: 'warning',
    });
    if (!confirmed) return;
    startTransition(async () => {
      setFeedback(null);
      const res = await updateStudentEnrollmentAction({
        enrollmentId,
        studentId: student.id,
        transferToCourseId: target,
      });
      if (res.success) {
        setFeedback({ type: 'ok', text: 'Course enrollment transferred.' });
        router.refresh();
      } else {
        setFeedback({ type: 'err', text: res.error || 'Transfer failed.' });
      }
    });
  };

  const handleSendEmail = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      setFeedback(null);
      const res = await bulkEmailStudentsAction({
        studentIds: [student.id],
        subject: emailSubject,
        message: emailBody,
      });
      if (res.succeeded > 0) {
        setEmailSubject('');
        setEmailBody('');
        setFeedback({ type: 'ok', text: 'Email accepted by Gmail SMTP.' });
        router.refresh();
      } else {
        setFeedback({
          type: 'err',
          text: res.failed[0]?.reason || 'Email delivery failed.',
        });
      }
    });
  };

  const handleAddNote = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      setFeedback(null);
      const res = await addStudentNoteAction(student.id, noteText);
      if (res.success) {
        setNoteText('');
        setFeedback({ type: 'ok', text: 'Internal note saved.' });
        router.refresh();
      } else {
        setFeedback({ type: 'err', text: res.error || 'Could not save note.' });
      }
    });
  };

  const handleDeleteNote = async (noteId: string) => {
    const confirmed = await dialog.confirm({
      title: 'Delete Internal Note',
      message: 'Are you sure you want to permanently delete this internal note?',
      confirmLabel: 'Delete Note',
      cancelLabel: 'Cancel',
      tone: 'danger',
    });
    if (!confirmed) return;
    startTransition(async () => {
      setFeedback(null);
      const res = await deleteStudentNoteAction(student.id, noteId);
      if (res.success) {
        setFeedback({ type: 'ok', text: 'Internal note deleted.' });
        router.refresh();
      } else {
        setFeedback({ type: 'err', text: res.error || 'Could not delete note.' });
      }
    });
  };

  const commEvents = data.auditLogs.filter(
    (l) =>
      l.action.includes('EMAIL') ||
      l.action.includes('PASSWORD_RESET') ||
      l.action.includes('ENROLLMENT')
  );

  return (
    <div className="p-6 sm:p-8 lg:p-10 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[#E3ECEA]">
        <div>
          <Link
            href="/admin/students"
            className="text-xs font-semibold text-[#176B68] hover:underline inline-block mb-2"
          >
            &larr; Back to Student Directory
          </Link>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#111817]">
            {student.name}
          </h1>
          <div className="text-xs text-[#586765] mt-1 flex flex-wrap gap-x-4 gap-y-1">
            <span>{student.email}</span>
            {student.phone && <span className="font-mono">{student.phone}</span>}
            <span>Registered {new Date(student.createdAt).toLocaleDateString('en-IN')}</span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <span
            className={`px-3 py-1 rounded-full text-xs font-semibold ${
              student.isActive
                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                : 'bg-rose-50 text-rose-700 border border-rose-200'
            }`}
          >
            {student.isActive ? 'Account Active' : 'Suspended'}
          </span>
          <button
            type="button"
            disabled={isPending}
            onClick={handleAccountToggle}
            className={`px-4 py-2 rounded-lg text-xs font-bold cursor-pointer ${
              student.isActive
                ? 'border border-rose-200 text-rose-700 hover:bg-rose-50'
                : 'bg-[#176B68] text-white hover:bg-[#104E4D]'
            }`}
          >
            {student.isActive ? 'Suspend Account' : 'Activate Account'}
          </button>
        </div>
      </div>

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

      {/* 8-Tab Navigation */}
      <div className="flex flex-wrap gap-1.5 border-b border-[#E3ECEA] pb-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id)}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === t.id
                ? 'bg-[#176B68] text-white'
                : 'text-[#586765] hover:bg-white hover:text-[#111817]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: Overview */}
      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="rounded-2xl bg-white border border-[#E3ECEA] p-6 space-y-3 text-xs">
            <h2 className="text-sm font-bold text-[#111817]">Identity &amp; Profile</h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <span className="text-[#586765] block">User ID</span>
                <span className="font-mono font-semibold text-[#111817]">{student.id}</span>
              </div>
              <div>
                <span className="text-[#586765] block">Phone</span>
                <span className="font-mono text-[#111817]">{student.phone || 'Not provided'}</span>
              </div>
              <div>
                <span className="text-[#586765] block">Location</span>
                <span className="text-[#111817]">
                  {[student.city, student.country].filter(Boolean).join(', ') || 'Not provided'}
                </span>
              </div>
              <div>
                <span className="text-[#586765] block">Education</span>
                <span className="text-[#111817]">{student.educationLevel || 'Not provided'}</span>
              </div>
            </div>
            {student.learningGoal && (
              <div className="pt-2 border-t border-[#E3ECEA]">
                <span className="text-[#586765] block">Learning Goal</span>
                <p className="text-[#111817] mt-0.5">{student.learningGoal}</p>
              </div>
            )}
          </div>

          <div className="rounded-2xl bg-white border border-[#E3ECEA] p-6 grid grid-cols-2 gap-4 text-xs">
            <div>
              <span className="text-[#586765] block">Total Enrollments</span>
              <span className="text-2xl font-bold text-[#111817]">{data.enrollments.length}</span>
            </div>
            <div>
              <span className="text-[#586765] block">Orders</span>
              <span className="text-2xl font-bold text-[#176B68]">{data.orders.length}</span>
            </div>
            <div>
              <span className="text-[#586765] block">Certificates</span>
              <span className="text-2xl font-bold text-[#111817]">{data.certificates.length}</span>
            </div>
            <div>
              <span className="text-[#586765] block">Audit Events</span>
              <span className="text-2xl font-bold text-[#111817]">{data.auditLogs.length}</span>
            </div>
          </div>

          {engagement && (
            <div className="md:col-span-2 rounded-2xl bg-white border border-[#E3ECEA] p-6 space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-[#111817]">
                  Engagement &amp; Retention Intelligence
                </h2>
                <Link
                  href="/admin/student-engagement"
                  className="text-xs font-semibold text-[#176B68] hover:underline"
                >
                  Open Engagement Dashboard &rarr;
                </Link>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div>
                  <span className="text-[#586765] block">Classification</span>
                  <span className="font-bold uppercase text-[#176B68]">
                    {engagement.segment === 'unavailable'
                      ? 'Activity data unavailable'
                      : engagement.segment.replace('_', ' ')}
                  </span>
                </div>
                <div>
                  <span className="text-[#586765] block">Last Recorded Activity</span>
                  <span className="font-semibold text-[#111817]">
                    {engagement.lastActivityAt
                      ? `${new Date(engagement.lastActivityAt).toLocaleDateString('en-IN')} (${engagement.daysSinceActivity}d ago)`
                      : 'Activity data unavailable'}
                  </span>
                </div>
                <div>
                  <span className="text-[#586765] block">Average Progress</span>
                  <span className="font-bold text-[#111817]">{engagement.avgProgress}%</span>
                </div>
                <div>
                  <span className="text-[#586765] block">Follow-up Status</span>
                  <span className="font-semibold capitalize text-[#111817]">
                    {engagement.followUp.status}
                  </span>
                </div>
              </div>
              <div>
                <span className="text-[#586765] font-semibold block mb-1.5">
                  Explainable Risk Indicators
                </span>
                {engagement.risks.length === 0 ? (
                  <p className="text-emerald-700 font-medium">No risk flags triggered.</p>
                ) : (
                  <ul className="space-y-1">
                    {engagement.risks.map((r) => (
                      <li
                        key={r.code}
                        className="px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900"
                      >
                        {r.explanation}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              {engagement.recentNotifications.length > 0 && (
                <div>
                  <span className="text-[#586765] font-semibold block mb-1.5">
                    Recent Engagement Notifications
                  </span>
                  <div className="space-y-1">
                    {engagement.recentNotifications.map((n) => (
                      <div
                        key={n.id}
                        className="flex justify-between py-1 border-b border-[#E3ECEA] last:border-0"
                      >
                        <span className="font-medium text-[#111817]">
                          {n.subject} ({n.status})
                        </span>
                        <span className="text-[#586765]">
                          {new Date(n.sentAt).toLocaleString('en-IN')}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {securitySummary && (
            <div className="bg-white rounded-2xl border border-[#E3ECEA] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-[#111817]">
                    Session &amp; MFA Security
                  </h2>
                  <p className="text-[11px] text-[#586765]">
                    Single-active-session telemetry and authenticator MFA status (secrets never exposed).
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isPending || !securitySummary.schemaReady || !securitySummary.activeSession}
                    onClick={async () => {
                      const ok = await dialog.confirm({
                        title: 'Revoke Active Session',
                        message: `Force sign out ${student.email} from their active device?`,
                        confirmLabel: 'Revoke Session',
                        cancelLabel: 'Cancel',
                        tone: 'danger',
                      });
                      if (!ok) return;
                      startTransition(async () => {
                        setFeedback(null);
                        const res = await revokeStudentActiveSessionAction(student.id);
                        if (res.success) {
                          setFeedback({ type: 'ok', text: 'Active student session revoked.' });
                          router.refresh();
                        }
                      });
                    }}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 disabled:opacity-50 cursor-pointer"
                  >
                    Revoke Active Session
                  </button>
                  <button
                    type="button"
                    disabled={isPending || !securitySummary.schemaReady || !securitySummary.mfa.isEnabled}
                    onClick={async () => {
                      const ok = await dialog.confirm({
                        title: 'Reset Student MFA',
                        message: `Reset MFA and revoke active sessions for ${student.email}? They will re-enroll their authenticator on next sign in.`,
                        confirmLabel: 'Reset MFA',
                        cancelLabel: 'Cancel',
                        tone: 'danger',
                      });
                      if (!ok) return;
                      startTransition(async () => {
                        setFeedback(null);
                        const res = await resetStudentMfaAction(student.id);
                        if (res.success) {
                          setFeedback({ type: 'ok', text: 'Student MFA reset and sessions revoked.' });
                          router.refresh();
                        }
                      });
                    }}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 disabled:opacity-50 cursor-pointer"
                  >
                    Reset MFA
                  </button>
                </div>
              </div>

              {!securitySummary.schemaReady ? (
                <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                  Pending migration: Apply <code>20261226000000_single_session_and_mfa.sql</code> to enable live session tracking and MFA telemetry.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div className="p-3.5 rounded-xl bg-[#F8FAFA] border border-[#E3ECEA] space-y-1.5">
                    <div className="font-bold text-[#111817]">Active Session</div>
                    <div>
                      Status:{' '}
                      <span className={securitySummary.activeSession ? 'text-emerald-700 font-semibold' : 'text-[#586765]'}>
                        {securitySummary.activeSession ? 'Active' : 'No active session'}
                      </span>
                    </div>
                    {securitySummary.activeSession && (
                      <>
                        <div>Device: {securitySummary.activeSession.deviceLabel || 'Unknown device'}</div>
                        <div>Created: {new Date(securitySummary.activeSession.createdAt).toLocaleString('en-IN')}</div>
                        <div>Last Activity: {new Date(securitySummary.activeSession.lastActivityAt).toLocaleString('en-IN')}</div>
                      </>
                    )}
                  </div>
                  <div className="p-3.5 rounded-xl bg-[#F8FAFA] border border-[#E3ECEA] space-y-1.5">
                    <div className="font-bold text-[#111817]">Two-Factor Authentication (TOTP)</div>
                    <div>
                      Enrollment:{' '}
                      <span className={securitySummary.mfa.isEnabled ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                        {securitySummary.mfa.isEnabled ? 'Enabled' : 'Not Enrolled'}
                      </span>
                    </div>
                    <div>
                      Last Verified:{' '}
                      {securitySummary.mfa.lastVerifiedAt
                        ? new Date(securitySummary.mfa.lastVerifiedAt).toLocaleString('en-IN')
                        : 'Never'}
                    </div>
                    <div>Unused Recovery Codes: {securitySummary.mfa.activeRecoveryCodesCount}</div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Enrollments */}
      {activeTab === 'enrollments' && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-white border border-[#E3ECEA] p-4 flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-[#111817]">Course &amp; Batch Enrollments</h3>
              <p className="text-xs text-[#586765]">
                Grant E-Learning or Live Training cohort access for {student.name}.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setGrantModalOpen(true)}
              className="h-10 px-5 rounded-xl bg-[#176B68] hover:bg-[#104E4D] text-white text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              + Grant Enrollment
            </button>
          </div>
          {grantModalOpen && (
            <GrantEnrollmentModal
              open={grantModalOpen}
              onClose={() => setGrantModalOpen(false)}
              courses={modalCourses}
              batches={enrollmentBatches || []}
              presetEmail={student.email}
              presetStudentName={student.name}
              onSuccess={(msg) => {
                setFeedback({ type: 'ok', text: msg });
                router.refresh();
              }}
            />
          )}

          <div className="space-y-3">
            {data.enrollments.length === 0 ? (
              <div className="rounded-2xl bg-white border border-[#E3ECEA] p-8 text-center text-xs text-[#586765]">
                No enrollments recorded for this student.
              </div>
            ) : (
              data.enrollments.map((enr) => (
                <div
                  key={enr.id}
                  className="rounded-2xl bg-white border border-[#E3ECEA] p-5 space-y-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-bold text-sm text-[#111817]">{enr.courseTitle}</div>
                      <div className="text-[#586765] font-mono">
                        Source: {enr.source} &bull; Enrolled:{' '}
                        {new Date(enr.enrolledAt).toLocaleDateString('en-IN')} &bull; Expiry:{' '}
                        {enr.expiresAt
                          ? new Date(enr.expiresAt).toLocaleDateString('en-IN')
                          : 'Lifetime'}
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-full font-semibold bg-[#F5F9F8] border border-[#E3ECEA] text-[#176B68]">
                      {enr.status}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E3ECEA]">
                    {enr.status !== 'active' && (
                      <button
                        type="button"
                        onClick={() => handleEnrollmentStatus(enr.id, 'active')}
                        className="px-3 py-1.5 rounded-lg bg-[#176B68] text-white font-semibold cursor-pointer"
                      >
                        Activate
                      </button>
                    )}
                    {enr.status === 'active' && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleEnrollmentStatus(enr.id, 'suspended')}
                          className="px-3 py-1.5 rounded-lg border border-amber-300 text-amber-800 font-semibold cursor-pointer"
                        >
                          Suspend
                        </button>
                        <button
                          type="button"
                          onClick={() => handleEnrollmentStatus(enr.id, 'revoked')}
                          className="px-3 py-1.5 rounded-lg border border-rose-200 text-rose-700 font-semibold cursor-pointer"
                        >
                          Revoke
                        </button>
                      </>
                    )}

                    <input
                      type="date"
                      value={expiryMap[enr.id] ?? (enr.expiresAt ? enr.expiresAt.slice(0, 10) : '')}
                      onChange={(e) =>
                        setExpiryMap((prev) => ({ ...prev, [enr.id]: e.target.value }))
                      }
                      className="h-8 px-2 rounded-lg border border-[#E3ECEA]"
                    />
                    <button
                      type="button"
                      onClick={() => handleSetExpiry(enr.id)}
                      className="px-3 py-1.5 rounded-lg border border-[#E3ECEA] font-semibold cursor-pointer"
                    >
                      Save Expiry
                    </button>

                    <select
                      value={transferTarget[enr.id] || ''}
                      onChange={(e) =>
                        setTransferTarget((prev) => ({ ...prev, [enr.id]: e.target.value }))
                      }
                      className="h-8 px-2 rounded-lg border border-[#E3ECEA] bg-white"
                    >
                      <option value="">Transfer to course...</option>
                      {data.courses
                        .filter((c) => c.id !== enr.courseId)
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.title}
                          </option>
                        ))}
                    </select>
                    {transferTarget[enr.id] && (
                      <button
                        type="button"
                        onClick={() => handleTransfer(enr.id)}
                        className="px-3 py-1.5 rounded-lg bg-[#081716] text-white font-semibold cursor-pointer"
                      >
                        Confirm Transfer
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 3: Learning Activity */}
      {activeTab === 'activity' && (
        <div className="space-y-4 text-xs">
          <div className="rounded-2xl bg-white border border-[#E3ECEA] overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E3ECEA] bg-[#F8FAFA] font-mono text-[10px] uppercase text-[#586765]">
                  <th className="py-3 px-4">Course</th>
                  <th className="py-3 px-4">Lessons</th>
                  <th className="py-3 px-4">Progress</th>
                  <th className="py-3 px-4">Updated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3ECEA]">
                {data.courseProgress.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-[#586765]">
                      No course progress recorded yet.
                    </td>
                  </tr>
                ) : (
                  data.courseProgress.map((cp) => (
                    <tr key={cp.id}>
                      <td className="py-3 px-4 font-semibold text-[#111817]">{cp.courseTitle}</td>
                      <td className="py-3 px-4">
                        {cp.completedLessonsCount} / {cp.totalLessonsCount}
                      </td>
                      <td className="py-3 px-4 font-mono font-bold text-[#176B68]">
                        {cp.progressPercentage}%
                      </td>
                      <td className="py-3 px-4 text-[#586765]">
                        {new Date(cp.updatedAt).toLocaleDateString('en-IN')}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="rounded-2xl bg-white border border-[#E3ECEA] overflow-x-auto">
            <div className="px-4 py-3 border-b border-[#E3ECEA] bg-[#F8FAFA] font-mono text-[10px] font-bold uppercase text-[#586765]">
              Recent Lesson Watch Activity
            </div>
            <table className="w-full text-left border-collapse">
              <tbody className="divide-y divide-[#E3ECEA]">
                {data.lessonActivity.length === 0 ? (
                  <tr>
                    <td className="py-8 text-center text-[#586765]">
                      No lesson watch events recorded yet.
                    </td>
                  </tr>
                ) : (
                  data.lessonActivity.map((la) => (
                    <tr key={la.id}>
                      <td className="py-3 px-4 font-semibold text-[#111817]">{la.lessonTitle}</td>
                      <td className="py-3 px-4 text-[#586765]">{la.courseTitle}</td>
                      <td className="py-3 px-4 font-mono">
                        {Math.round(la.videoProgressSeconds)}s watched
                      </td>
                      <td className="py-3 px-4">
                        {la.isCompleted ? 'Completed' : 'In Progress'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: Payments */}
      {activeTab === 'payments' && (
        <div className="space-y-6">
          <div className="rounded-2xl bg-white border border-[#E3ECEA] p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div>
              <span className="text-[#586765]">Purchase Lifecycle Stage: </span>
              <span className="font-mono font-bold uppercase text-[#176B68]">
                {(data.purchaseStage || 'registered_never_purchased').replace(/_/g, ' ')}
              </span>
            </div>
            <Link
              href="/admin/payments"
              className="font-semibold text-[#102B46] hover:underline"
            >
              Open Admin Payments &amp; Transactions &rarr;
            </Link>
          </div>

          <div className="rounded-2xl bg-white border border-[#E3ECEA] overflow-x-auto text-xs">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E3ECEA] bg-[#F8FAFA] font-mono text-[10px] uppercase text-[#586765]">
                  <th className="py-3 px-4">Order #</th>
                  <th className="py-3 px-4">Course</th>
                  <th className="py-3 px-4">Amount</th>
                  <th className="py-3 px-4">Payment ID</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3ECEA]">
                {data.orders.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-[#586765]">
                      No orders or payments found for this student.
                    </td>
                  </tr>
                ) : (
                  data.orders.map((o) => (
                    <tr key={o.id}>
                      <td className="py-3 px-4 font-mono font-bold text-[#176B68]">{o.orderNumber}</td>
                      <td className="py-3 px-4 font-semibold text-[#111817]">{o.courseTitle}</td>
                      <td className="py-3 px-4 font-semibold">₹{o.totalAmount.toLocaleString('en-IN')}</td>
                      <td className="py-3 px-4 font-mono text-[#586765]">
                        {o.razorpayPaymentId || '—'}
                      </td>
                      <td className="py-3 px-4 uppercase font-mono">{o.paymentStatus || o.status}</td>
                      <td className="py-3 px-4 text-[#586765]">
                        {new Date(o.createdAt).toLocaleDateString('en-IN')}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {data.paymentAttempts && data.paymentAttempts.length > 0 && (
            <div className="rounded-2xl bg-white border border-[#E3ECEA] overflow-x-auto text-xs">
              <div className="px-4 py-3 border-b border-[#E3ECEA] font-bold text-[#111817]">
                Payment Attempts ({data.paymentAttempts.length})
              </div>
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E3ECEA] bg-[#F8FAFA] font-mono text-[10px] uppercase text-[#586765]">
                    <th className="py-2.5 px-4">Order #</th>
                    <th className="py-2.5 px-4">Attempt</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4">Gateway IDs</th>
                    <th className="py-2.5 px-4">Failure Reason</th>
                    <th className="py-2.5 px-4">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E3ECEA]">
                  {data.paymentAttempts.map((a) => (
                    <tr key={a.id}>
                      <td className="py-2.5 px-4 font-mono font-bold">{a.orderNumber}</td>
                      <td className="py-2.5 px-4 font-mono">#{a.attemptNumber}</td>
                      <td className="py-2.5 px-4 uppercase font-mono">{a.status}</td>
                      <td className="py-2.5 px-4 font-mono text-[11px] text-[#586765]">
                        {a.razorpayPaymentId || a.razorpayOrderId || '—'}
                      </td>
                      <td className="py-2.5 px-4 text-red-700">
                        {a.errorDescription || a.errorCode || '—'}
                      </td>
                      <td className="py-2.5 px-4 text-[#586765]">
                        {new Date(a.createdAt).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {data.supportRequests && data.supportRequests.length > 0 && (
            <div className="rounded-2xl bg-white border border-[#E3ECEA] overflow-x-auto text-xs">
              <div className="px-4 py-3 border-b border-[#E3ECEA] font-bold text-[#111817]">
                Payment Support Requests ({data.supportRequests.length})
              </div>
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E3ECEA] bg-[#F8FAFA] font-mono text-[10px] uppercase text-[#586765]">
                    <th className="py-2.5 px-4">Reference</th>
                    <th className="py-2.5 px-4">Order #</th>
                    <th className="py-2.5 px-4">Category</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4">Created</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E3ECEA]">
                  {data.supportRequests.map((s) => (
                    <tr key={s.id}>
                      <td className="py-2.5 px-4 font-mono font-bold text-[#176B68]">{s.referenceCode}</td>
                      <td className="py-2.5 px-4 font-mono">{s.orderNumber}</td>
                      <td className="py-2.5 px-4">{s.category.replace(/_/g, ' ')}</td>
                      <td className="py-2.5 px-4 uppercase font-mono">{s.status}</td>
                      <td className="py-2.5 px-4 text-[#586765]">
                        {new Date(s.createdAt).toLocaleDateString('en-IN')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 5: Certificates */}
      {activeTab === 'certificates' && (
        <div className="rounded-2xl bg-white border border-[#E3ECEA] overflow-x-auto text-xs">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E3ECEA] bg-[#F8FAFA] font-mono text-[10px] uppercase text-[#586765]">
                <th className="py-3 px-4">Certificate #</th>
                <th className="py-3 px-4">Course</th>
                <th className="py-3 px-4">Verification Code</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Issued</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E3ECEA]">
              {data.certificates.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-[#586765]">
                    No certificates issued to this student yet.
                  </td>
                </tr>
              ) : (
                data.certificates.map((c) => (
                  <tr key={c.id}>
                    <td className="py-3 px-4 font-mono font-bold text-[#176B68]">
                      {c.certificateNumber}
                    </td>
                    <td className="py-3 px-4 font-semibold">{c.courseTitle}</td>
                    <td className="py-3 px-4 font-mono">{c.verificationCode}</td>
                    <td className="py-3 px-4 uppercase font-mono">{c.status}</td>
                    <td className="py-3 px-4 text-[#586765]">
                      {new Date(c.issuedAt).toLocaleDateString('en-IN')}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 6: Communication */}
      {activeTab === 'communication' && (
        <div className="space-y-4 text-xs">
          <form
            onSubmit={handleSendEmail}
            className="rounded-2xl bg-white border border-[#E3ECEA] p-5 space-y-3"
          >
            <h2 className="text-sm font-bold text-[#111817]">
              Send Direct Notification (Gmail SMTP)
            </h2>
            <input
              type="text"
              required
              value={emailSubject}
              onChange={(e) => setEmailSubject(e.target.value)}
              placeholder="Email subject"
              className="w-full h-10 px-3 rounded-lg border border-[#E3ECEA]"
            />
            <textarea
              rows={3}
              required
              value={emailBody}
              onChange={(e) => setEmailBody(e.target.value)}
              placeholder="Write message to student..."
              className="w-full p-3 rounded-lg border border-[#E3ECEA]"
            />
            <button
              type="submit"
              disabled={isPending}
              className="px-4 py-2 rounded-lg bg-[#176B68] text-white font-bold cursor-pointer"
            >
              {isPending ? 'Sending...' : 'Send Email'}
            </button>
          </form>

          <div className="rounded-2xl bg-white border border-[#E3ECEA] p-5 space-y-2">
            <h3 className="font-bold text-[#111817]">Tracked Email &amp; Access Events</h3>
            {commEvents.length === 0 ? (
              <p className="text-[#586765]">No tracked communication events recorded yet.</p>
            ) : (
              commEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="py-2 border-b border-[#E3ECEA] last:border-0 flex justify-between"
                >
                  <span className="font-mono font-semibold text-[#176B68]">{ev.action}</span>
                  <span className="text-[#586765]">
                    {new Date(ev.timestamp).toLocaleString('en-IN')}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 7: Internal Notes */}
      {activeTab === 'notes' && (
        <div className="space-y-4 text-xs">
          {data.notesPendingMigration && (
            <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 text-amber-900">
              <strong>Pending Migration Approval:</strong> Apply{' '}
              <code className="font-mono">supabase/migrations/20261224000001_student_notes.sql</code>{' '}
              after owner approval to persist internal admin notes.
            </div>
          )}

          <form
            onSubmit={handleAddNote}
            className="rounded-2xl bg-white border border-[#E3ECEA] p-5 space-y-3"
          >
            <h2 className="text-sm font-bold text-[#111817]">Add Internal Admin Note</h2>
            <textarea
              rows={3}
              required
              minLength={2}
              maxLength={5000}
              disabled={data.notesPendingMigration}
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              placeholder="Admin-only note (never visible to students)..."
              className="w-full p-3 rounded-lg border border-[#E3ECEA] disabled:bg-[#F8FAFA]"
            />
            <button
              type="submit"
              disabled={isPending || data.notesPendingMigration}
              className="px-4 py-2 rounded-lg bg-[#176B68] text-white font-bold cursor-pointer disabled:opacity-50"
            >
              Save Note
            </button>
          </form>

          <div className="space-y-2.5">
            {data.notes.length === 0 ? (
              <div className="rounded-2xl bg-white border border-[#E3ECEA] p-6 text-center text-[#586765]">
                No internal notes recorded for this student.
              </div>
            ) : (
              data.notes.map((n) => (
                <div
                  key={n.id}
                  className="rounded-2xl bg-white border border-[#E3ECEA] p-4 flex justify-between gap-4"
                >
                  <div>
                    <p className="text-[#111817] leading-relaxed">{n.noteContent}</p>
                    <div className="text-[11px] text-[#586765] mt-1 font-mono">
                      By {n.createdByName} &bull; {new Date(n.createdAt).toLocaleString('en-IN')}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteNote(n.id)}
                    className="text-rose-700 font-semibold shrink-0 cursor-pointer"
                  >
                    Delete
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 8: Audit History */}
      {activeTab === 'audit' && (
        <div className="rounded-2xl bg-white border border-[#E3ECEA] overflow-x-auto text-xs">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E3ECEA] bg-[#F8FAFA] font-mono text-[10px] uppercase text-[#586765]">
                <th className="py-3 px-4">Action</th>
                <th className="py-3 px-4">Entity</th>
                <th className="py-3 px-4">Details</th>
                <th className="py-3 px-4">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E3ECEA]">
              {data.auditLogs.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-[#586765]">
                    No audit log entries recorded for this student.
                  </td>
                </tr>
              ) : (
                data.auditLogs.map((a) => (
                  <tr key={a.id}>
                    <td className="py-3 px-4 font-mono font-bold text-[#176B68]">{a.action}</td>
                    <td className="py-3 px-4 font-mono text-[#586765]">
                      {a.entityType}:{a.entityId}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-[#586765] max-w-xs truncate">
                      {a.metadata ? JSON.stringify(a.metadata) : '—'}
                    </td>
                    <td className="py-3 px-4 text-[#586765]">
                      {new Date(a.timestamp).toLocaleString('en-IN')}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
