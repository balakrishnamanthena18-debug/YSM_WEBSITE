'use client';

import React, { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import {
  lookupStudentAccountForAdminAction,
  manualEnrollStudentAction,
  resendStudentActivationAction,
} from '@/app/actions/admin';
import type {
  GrantEnrollmentBatchOption,
  GrantEnrollmentCourseOption,
} from '@/lib/admin/enrollment-catalog';

type LearningMode = 'E_LEARNING' | 'LIVE_TRAINING';

interface GrantEnrollmentModalProps {
  open: boolean;
  onClose: () => void;
  courses: GrantEnrollmentCourseOption[];
  batches: GrantEnrollmentBatchOption[];
  presetEmail?: string;
  presetStudentName?: string;
  onSuccess?: (message: string) => void;
}

export function GrantEnrollmentModal({
  open,
  onClose,
  courses,
  batches,
  presetEmail = '',
  presetStudentName = '',
  onSuccess,
}: GrantEnrollmentModalProps) {
  const [email, setEmail] = useState(presetEmail);
  const [studentName, setStudentName] = useState(presetStudentName);
  const [courseSearch, setCourseSearch] = useState('');
  const [courseId, setCourseId] = useState(() => courses[0]?.id || '');
  const [learningMode, setLearningMode] = useState<LearningMode | ''>(() => {
    const first = courses[0];
    if (!first) return '';
    return first.supportsELearning ? 'E_LEARNING' : 'LIVE_TRAINING';
  });
  const [batchId, setBatchId] = useState('');
  const [accountLookup, setAccountLookup] = useState<{
    emailChecked: string;
    status: 'idle' | 'checking' | 'invalid' | 'not_found' | 'active' | 'pending_activation' | 'suspended' | 'non_student';
    name?: string;
    role?: string;
  }>({ emailChecked: '', status: 'idle' });
  const [resending, setResending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    const justOpened = !wasOpenRef.current;
    wasOpenRef.current = true;
    if (!justOpened) return;

    setErrorMsg(null);
    setInfoMsg(null);
    if (presetEmail) {
      setEmail(presetEmail);
      setStudentName(presetStudentName);
      setAccountLookup({
        emailChecked: presetEmail.trim().toLowerCase(),
        status: 'active',
        name: presetStudentName || undefined,
      });
    } else {
      const first = courses[0];
      setEmail('');
      setStudentName('');
      setCourseSearch('');
      setCourseId(first?.id || '');
      setLearningMode(!first ? '' : first.supportsELearning ? 'E_LEARNING' : 'LIVE_TRAINING');
      setBatchId('');
      setAccountLookup({ emailChecked: '', status: 'idle' });
    }
  }, [open, presetEmail, presetStudentName, courses]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const filteredCourses = useMemo(() => {
    const q = courseSearch.trim().toLowerCase();
    if (!q) return courses;
    return courses.filter((c) => c.title.toLowerCase().includes(q));
  }, [courses, courseSearch]);

  const selectedCourse = useMemo(
    () => filteredCourses.find((c) => c.id === courseId) || filteredCourses[0] || null,
    [courseId, filteredCourses]
  );

  // Resolve available learning modes for the selected course
  const availableModes = useMemo(() => {
    if (!selectedCourse) return [] as LearningMode[];
    const modes: LearningMode[] = [];
    if (selectedCourse.supportsELearning) modes.push('E_LEARNING');
    if (selectedCourse.supportsLiveTraining) modes.push('LIVE_TRAINING');
    return modes;
  }, [selectedCourse]);

  // Keep learningMode valid whenever course changes
  const effectiveMode: LearningMode | '' = useMemo(() => {
    if (availableModes.length === 0) return '';
    if (learningMode && availableModes.includes(learningMode)) return learningMode;
    return availableModes[0];
  }, [availableModes, learningMode]);

  const eligibleBatches = useMemo(() => {
    if (effectiveMode !== 'LIVE_TRAINING' || !selectedCourse) return [];
    return batches.filter((b) => b.courseId === selectedCourse.id);
  }, [effectiveMode, batches, selectedCourse]);

  const effectiveBatchId = useMemo(() => {
    if (effectiveMode !== 'LIVE_TRAINING') return '';
    if (eligibleBatches.some((b) => b.id === batchId)) return batchId;
    return eligibleBatches[0]?.id || '';
  }, [effectiveMode, eligibleBatches, batchId]);

  const runEmailLookup = async (targetEmail: string) => {
    const clean = targetEmail.trim().toLowerCase();
    if (!clean || clean === accountLookup.emailChecked) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      setAccountLookup({ emailChecked: clean, status: 'invalid' });
      return;
    }
    setAccountLookup({ emailChecked: clean, status: 'checking' });
    try {
      const res = await lookupStudentAccountForAdminAction(clean);
      setAccountLookup({
        emailChecked: clean,
        status: res.status,
        name: res.name,
        role: res.role,
      });
    } catch {
      setAccountLookup({ emailChecked: clean, status: 'idle' });
    }
  };

  const handleCourseChange = (nextCourseId: string) => {
    setCourseId(nextCourseId);
    setBatchId('');
    setErrorMsg(null);
    const nextCourse = courses.find((c) => c.id === nextCourseId);
    if (nextCourse) {
      if (nextCourse.supportsELearning && !nextCourse.supportsLiveTraining) {
        setLearningMode('E_LEARNING');
      } else if (!nextCourse.supportsELearning && nextCourse.supportsLiveTraining) {
        setLearningMode('LIVE_TRAINING');
      } else if (nextCourse.supportsELearning) {
        setLearningMode('E_LEARNING');
      }
    }
  };

  const handleResendActivation = async () => {
    if (resending || !email.trim()) return;
    setResending(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const res = await resendStudentActivationAction(email.trim());
      if (res.success) {
        setInfoMsg('Confirmation & activation email resent successfully.');
      } else {
        setErrorMsg(res.error || 'Unable to resend confirmation email.');
      }
    } finally {
      setResending(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isPending) return;
    setErrorMsg(null);
    setInfoMsg(null);

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMsg('Please enter a valid student email address.');
      return;
    }
    if (!selectedCourse) {
      setErrorMsg('Please select an approved course.');
      return;
    }
    if (!effectiveMode) {
      setErrorMsg('Please select a valid learning mode for this course.');
      return;
    }
    if (effectiveMode === 'LIVE_TRAINING' && !effectiveBatchId) {
      setErrorMsg('Please select an active live batch/cohort for Live Training.');
      return;
    }

    startTransition(async () => {
      const res = await manualEnrollStudentAction(
        cleanEmail,
        selectedCourse.id,
        effectiveMode,
        effectiveMode === 'LIVE_TRAINING' ? effectiveBatchId : undefined,
        studentName.trim() || undefined
      );

      if (res.success) {
        const modeLabel = effectiveMode === 'LIVE_TRAINING' ? 'Live Training' : 'E-Learning';
        const suffix = res.invitedNewAccount
          ? ' New student account created and activation email dispatched.'
          : res.pendingActivation
          ? ' Account is awaiting student email activation.'
          : ' Confirmation email dispatched.';
        const msg = `Granted ${modeLabel} access to "${selectedCourse.title}" for ${cleanEmail}.${suffix}`;
        onSuccess?.(msg);
        onClose();
      } else {
        setErrorMsg(res.error || 'Could not grant enrollment.');
      }
    });
  };

  if (!open) return null;

  const canSubmit =
    !isPending &&
    Boolean(email.trim()) &&
    Boolean(selectedCourse) &&
    Boolean(effectiveMode) &&
    (effectiveMode !== 'LIVE_TRAINING' || Boolean(effectiveBatchId)) &&
    accountLookup.status !== 'suspended' &&
    accountLookup.status !== 'non_student';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="grant-enrollment-title"
    >
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-2xl border border-[#E3ECEA] shadow-xl w-full max-w-lg max-h-[92vh] overflow-y-auto p-6 space-y-5 text-xs"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#E3ECEA] pb-3.5">
          <div>
            <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#176B68]">
              Admin Access Control
            </span>
            <h2 id="grant-enrollment-title" className="text-base font-bold text-[#111817] mt-0.5">
              Grant Enrollment
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Grant Enrollment dialog"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[#586765] hover:bg-[#F5F8F7] hover:text-[#111817] text-lg font-bold cursor-pointer"
          >
            &times;
          </button>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 font-medium" role="alert">
            {errorMsg}
          </div>
        )}
        {infoMsg && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-medium">
            {infoMsg}
          </div>
        )}

        {/* Field 1: Student Email */}
        <div className="space-y-2">
          <label htmlFor="grant-student-email" className="block font-semibold text-[#111817]">
            1. Student Email *
          </label>
          <input
            id="grant-student-email"
            type="email"
            required
            readOnly={Boolean(presetEmail)}
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (accountLookup.emailChecked !== e.target.value.trim().toLowerCase()) {
                setAccountLookup({ emailChecked: '', status: 'idle' });
              }
            }}
            onBlur={(e) => runEmailLookup(e.target.value)}
            placeholder="student@example.com"
            className="w-full h-10 px-3 rounded-xl border border-[#E3ECEA] text-sm text-[#111817] focus:outline-none focus:border-[#176B68] read-only:bg-[#F8FAFA]"
          />

          {/* Account Status Feedback */}
          {accountLookup.status === 'checking' && (
            <p className="text-[11px] text-[#586765]">Checking student account...</p>
          )}
          {accountLookup.status === 'active' && (
            <p className="text-[11px] text-[#176B68] font-medium">
              Existing active student{accountLookup.name ? `: ${accountLookup.name}` : ''} (no duplicate account will be created).
            </p>
          )}
          {accountLookup.status === 'pending_activation' && (
            <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
              <span>
                Pending email activation{accountLookup.name ? ` (${accountLookup.name})` : ''}. Enrollment will be granted, and access unlocks after activation.
              </span>
              <button
                type="button"
                onClick={handleResendActivation}
                disabled={resending}
                className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-[11px] font-bold text-amber-900 hover:bg-amber-100 cursor-pointer"
              >
                {resending ? 'Sending...' : 'Resend Confirmation'}
              </button>
            </div>
          )}
          {accountLookup.status === 'not_found' && (
            <div className="space-y-2 p-3 rounded-xl bg-[#F5F9F8] border border-[#D4E2E0]">
              <p className="text-[11px] text-[#102B46] font-medium">
                New student: an inactive account will be created and a secure single-use activation link will be emailed.
              </p>
              <div>
                <label htmlFor="grant-student-name" className="block text-[11px] font-semibold text-[#111817] mb-1">
                  Student Full Name (Optional)
                </label>
                <input
                  id="grant-student-name"
                  type="text"
                  value={studentName}
                  onChange={(e) => setStudentName(e.target.value)}
                  placeholder="e.g. Aarav Sharma"
                  className="w-full h-9 px-3 rounded-lg border border-[#E3ECEA] bg-white text-xs text-[#111817] focus:outline-none focus:border-[#176B68]"
                />
              </div>
            </div>
          )}
          {accountLookup.status === 'suspended' && (
            <p className="text-[11px] text-red-700 font-semibold">
              This student account is suspended. Reactivate it from Student 360° before granting enrollment.
            </p>
          )}
          {accountLookup.status === 'non_student' && (
            <p className="text-[11px] text-red-700 font-semibold">
              This email belongs to a {accountLookup.role} account and cannot receive student enrollment.
            </p>
          )}
        </div>

        {/* Field 2: Searchable Approved Course Selection */}
        <div className="space-y-2">
          <label htmlFor="grant-course-search" className="block font-semibold text-[#111817]">
            2. Course * <span className="font-normal text-[#586765]">({courses.length} approved courses)</span>
          </label>
          <input
            id="grant-course-search"
            type="text"
            value={courseSearch}
            onChange={(e) => setCourseSearch(e.target.value)}
            placeholder="Search approved courses..."
            className="w-full h-9 px-3 rounded-xl border border-[#E3ECEA] bg-[#F8FAFA] text-xs text-[#111817] focus:outline-none focus:border-[#176B68]"
          />
          <select
            id="grant-course-select"
            aria-label="Select course"
            value={selectedCourse?.id || ''}
            onChange={(e) => handleCourseChange(e.target.value)}
            className="w-full h-10 px-3 rounded-xl border border-[#E3ECEA] bg-white text-xs font-medium text-[#111817] focus:outline-none focus:border-[#176B68]"
          >
            {filteredCourses.length === 0 ? (
              <option value="">No matching approved courses</option>
            ) : (
              filteredCourses.map((c) => {
                const tag =
                  c.supportsELearning && c.supportsLiveTraining
                    ? 'E-Learning + Live Training'
                    : c.supportsELearning
                    ? 'E-Learning'
                    : 'Live Training';
                return (
                  <option key={c.id} value={c.id}>
                    {c.title} ({tag})
                  </option>
                );
              })
            )}
          </select>
        </div>

        {/* Field 3: Learning Mode Selector */}
        <div className="space-y-2">
          <span className="block font-semibold text-[#111817]">3. Learning Mode *</span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {availableModes.includes('E_LEARNING') && (
              <button
                type="button"
                aria-pressed={effectiveMode === 'E_LEARNING'}
                onClick={() => {
                  setLearningMode('E_LEARNING');
                  setBatchId('');
                  setErrorMsg(null);
                }}
                className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                  effectiveMode === 'E_LEARNING'
                    ? 'border-[#176B68] bg-[#EBF7F5] ring-2 ring-[#176B68]/20'
                    : 'border-[#E3ECEA] bg-white hover:border-[#16B6B8]/60'
                }`}
              >
                <div className="flex items-center gap-2 mb-1">
                  <svg
                    className={`w-4 h-4 shrink-0 ${
                      effectiveMode === 'E_LEARNING' ? 'text-[#176B68]' : 'text-[#586765]'
                    }`}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    aria-hidden="true"
                  >
                    <rect x="2" y="3" width="20" height="14" rx="2" />
                    <path d="m10 8 4 2.5-4 2.5V8z" fill="currentColor" stroke="none" />
                    <path d="M8 21h8M12 17v4" />
                  </svg>
                  <span className="text-xs font-bold text-[#111817]">E-Learning</span>
                </div>
                <p className="text-[11px] font-semibold text-[#176B68]">Self-Paced Learning</p>
                <p className="text-[11px] text-[#586765] mt-1 leading-snug">
                  Students access recorded lessons and learn at their own pace.
                </p>
              </button>
            )}

            {availableModes.includes('LIVE_TRAINING') && (
              <button
                type="button"
                aria-pressed={effectiveMode === 'LIVE_TRAINING'}
                onClick={() => {
                  setLearningMode('LIVE_TRAINING');
                  setErrorMsg(null);
                }}
                className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                  effectiveMode === 'LIVE_TRAINING'
                    ? 'border-[#176B68] bg-[#EBF7F5] ring-2 ring-[#176B68]/20'
                    : 'border-[#E3ECEA] bg-white hover:border-[#16B6B8]/60'
                }`}
              >
                <div className="flex items-center gap-2 mb-1">
                  <svg
                    className={`w-4 h-4 shrink-0 ${
                      effectiveMode === 'LIVE_TRAINING' ? 'text-[#176B68]' : 'text-[#586765]'
                    }`}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    aria-hidden="true"
                  >
                    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                    <circle cx="9" cy="7" r="4" />
                    <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                  </svg>
                  <span className="text-xs font-bold text-[#111817]">Live Training</span>
                </div>
                <p className="text-[11px] font-semibold text-[#176B68]">Instructor-Led Cohort</p>
                <p className="text-[11px] text-[#586765] mt-1 leading-snug">
                  Students join scheduled instructor-led sessions.
                </p>
              </button>
            )}
          </div>
          {selectedCourse && availableModes.length === 1 && (
            <p className="text-[11px] text-[#586765]">
              {availableModes[0] === 'E_LEARNING'
                ? 'This course is configured for E-Learning only. Select a Live Training or dual-mode course for cohort enrollment.'
                : 'This course is configured for instructor-led Live Training only.'}
            </p>
          )}
        </div>

        {/* Field 4: Conditional Batch / Cohort Selection */}
        {effectiveMode === 'LIVE_TRAINING' && selectedCourse && (
          <div className="space-y-2 pt-1">
            <label htmlFor="grant-batch-select" className="block font-semibold text-[#111817]">
              4. Batch / Cohort *
            </label>
            {eligibleBatches.length === 0 ? (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 space-y-1.5">
                <p className="font-semibold">
                  No open live batches with available seats for {selectedCourse.title}.
                </p>
                <Link
                  href={`/admin/courses/${selectedCourse.id}/batches`}
                  className="inline-block text-[11px] font-bold text-[#176B68] underline"
                >
                  Create or publish a batch in Batch Management &rarr;
                </Link>
              </div>
            ) : (
              <>
                <select
                  id="grant-batch-select"
                  value={effectiveBatchId}
                  onChange={(e) => setBatchId(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-[#E3ECEA] bg-white text-xs font-medium text-[#111817] focus:outline-none focus:border-[#176B68]"
                >
                  {eligibleBatches.map((b) => {
                    const seatsText =
                      b.availableSeats !== null
                        ? `${b.availableSeats}/${b.maxCapacity} seats left`
                        : 'Open seats';
                    return (
                      <option key={b.id} value={b.id}>
                        {b.batchCode} — {b.title} ({b.instructorName} • {seatsText})
                      </option>
                    );
                  })}
                </select>
                {(() => {
                  const chosen = eligibleBatches.find((b) => b.id === effectiveBatchId);
                  if (!chosen) return null;
                  return (
                    <div className="px-3 py-2 rounded-lg bg-[#F8FAFA] border border-[#E3ECEA] text-[11px] text-[#586765] flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <strong className="text-[#111817]">{chosen.instructorName}</strong> &bull; {chosen.scheduleDescription}
                      </span>
                      {chosen.availableSeats !== null && (
                        <span className="font-mono font-semibold text-[#176B68]">
                          {chosen.availableSeats} of {chosen.maxCapacity} seats available
                        </span>
                      )}
                    </div>
                  );
                })()}
              </>
            )}
          </div>
        )}

        {/* Footer Actions */}
        <div className="flex justify-end gap-2.5 pt-3 border-t border-[#E3ECEA]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-[#E3ECEA] font-semibold text-[#586765] hover:bg-[#F8FAFA] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!canSubmit}
            className="px-5 py-2 rounded-xl bg-[#176B68] hover:bg-[#104E4D] text-white font-bold transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            {isPending ? 'Granting...' : 'Grant Access'}
          </button>
        </div>
      </form>
    </div>
  );
}
