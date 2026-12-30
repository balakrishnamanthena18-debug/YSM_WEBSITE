'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { Course, InstructorViewRecord } from '@/lib/db/schema';
import {
  createAdminInstructorAction,
  updateAdminInstructorAction,
  updateInstructorAssignmentsAction,
  setInstructorActiveStatusAction,
  checkInstructorDeletionEligibilityAction,
  deleteAdminInstructorAction,
} from '@/app/actions/admin-instructors';

interface InstructorsManagementViewProps {
  instructors: InstructorViewRecord[];
  courses: Course[];
  currentAdminId: string;
}

interface FormState {
  name: string;
  email: string;
  title: string;
  bio: string;
  expertiseText: string;
  assignedCourseIds: string[];
  isActive: boolean;
}

const EMPTY_FORM: FormState = {
  name: '',
  email: '',
  title: '',
  bio: '',
  expertiseText: '',
  assignedCourseIds: [],
  isActive: true,
};

function getAssignedCourses(inst: InstructorViewRecord, courses: Course[]): Course[] {
  return courses.filter(
    (c) =>
      c.instructorId === inst.id ||
      inst.assignedCourseIds?.includes(c.id)
  );
}

function parseExpertiseInput(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(',')) {
    const cleaned = part.trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
  }
  return out;
}

export function InstructorsManagementView({
  instructors,
  courses,
  currentAdminId,
}: InstructorsManagementViewProps) {
  const router = useRouter();
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  // Add / Edit modal
  const [editorMode, setEditorMode] = useState<'create' | 'edit' | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Assignments modal
  const [assignTarget, setAssignTarget] = useState<InstructorViewRecord | null>(null);
  const [assignSelection, setAssignSelection] = useState<string[]>([]);
  const [assignSaving, setAssignSaving] = useState(false);
  const [assignError, setAssignError] = useState<string | null>(null);

  // Details modal
  const [detailsTarget, setDetailsTarget] = useState<InstructorViewRecord | null>(null);

  // Activate / Deactivate confirmation modal
  const [statusTarget, setStatusTarget] = useState<{
    instructor: InstructorViewRecord;
    nextActive: boolean;
  } | null>(null);
  const [statusSaving, setStatusSaving] = useState(false);

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<InstructorViewRecord | null>(null);
  const [deleteChecking, setDeleteChecking] = useState(false);
  const [deleteEligible, setDeleteEligible] = useState(false);
  const [deleteConfirmChecked, setDeleteConfirmChecked] = useState(false);
  const [deleteBlockingReasons, setDeleteBlockingReasons] = useState<string[]>([]);
  const [deleteCheckFailed, setDeleteCheckFailed] = useState(false);
  const [deleteSaving, setDeleteSaving] = useState(false);
  const [deleteDeactivating, setDeleteDeactivating] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const activeCount = useMemo(
    () => instructors.filter((i) => i.isActive !== false).length,
    [instructors]
  );

  const filteredInstructors = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return instructors.filter((inst) => {
      const isActive = inst.isActive !== false;
      if (statusFilter === 'active' && !isActive) return false;
      if (statusFilter === 'inactive' && isActive) return false;
      if (!q) return true;
      return (
        inst.name.toLowerCase().includes(q) ||
        inst.email.toLowerCase().includes(q) ||
        inst.title.toLowerCase().includes(q) ||
        inst.expertise.some((e) => e.toLowerCase().includes(q))
      );
    });
  }, [instructors, searchTerm, statusFilter]);

  const openCreateModal = () => {
    setForm(EMPTY_FORM);
    setEditingId(null);
    setFormError(null);
    setEditorMode('create');
    setOpenMenuId(null);
  };

  const openEditModal = (inst: InstructorViewRecord) => {
    const assigned = getAssignedCourses(inst, courses).map((c) => c.id);
    setForm({
      name: inst.name,
      email: inst.email,
      title: inst.title,
      bio: inst.bio,
      expertiseText: inst.expertise.join(', '),
      assignedCourseIds: assigned,
      isActive: inst.isActive !== false,
    });
    setEditingId(inst.id);
    setFormError(null);
    setEditorMode('edit');
    setOpenMenuId(null);
  };

  const openAssignmentsModal = (inst: InstructorViewRecord) => {
    const assigned = getAssignedCourses(inst, courses).map((c) => c.id);
    setAssignTarget(inst);
    setAssignSelection(assigned);
    setAssignError(null);
    setOpenMenuId(null);
  };

  const toggleFormCourse = (courseId: string) => {
    setForm((prev) => ({
      ...prev,
      assignedCourseIds: prev.assignedCourseIds.includes(courseId)
        ? prev.assignedCourseIds.filter((id) => id !== courseId)
        : [...prev.assignedCourseIds, courseId],
    }));
  };

  const toggleAssignCourse = (courseId: string) => {
    setAssignSelection((prev) =>
      prev.includes(courseId) ? prev.filter((id) => id !== courseId) : [...prev, courseId]
    );
  };

  const handleSaveInstructor = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const expertise = parseExpertiseInput(form.expertiseText);
    const payload = {
      name: form.name.trim(),
      email: form.email.trim().toLowerCase(),
      title: form.title.trim(),
      bio: form.bio.trim(),
      expertise,
      assignedCourseIds: form.assignedCourseIds,
      isActive: form.isActive,
    };

    if (payload.name.length < 2) {
      setFormError('Full name must be at least 2 characters.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(payload.email)) {
      setFormError('Please enter a valid email address.');
      return;
    }
    if (payload.title.length < 2) {
      setFormError('Professional designation is required.');
      return;
    }

    setSaving(true);
    try {
      const res =
        editorMode === 'create'
          ? await createAdminInstructorAction(payload)
          : await updateAdminInstructorAction(editingId || '', payload);

      if (!res.success) {
        setFormError(res.error || 'Unable to save instructor.');
        return;
      }

      setEditorMode(null);
      setEditingId(null);
      setBanner({
        type: 'success',
        text:
          editorMode === 'create'
            ? `Instructor "${payload.name}" added successfully. They can set their password using Forgot Password / activation.`
            : `Faculty profile for "${payload.name}" updated successfully.`,
      });
      router.refresh();
    } catch {
      setFormError('An unexpected error occurred. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAssignments = async () => {
    if (!assignTarget) return;
    setAssignSaving(true);
    setAssignError(null);
    try {
      const res = await updateInstructorAssignmentsAction(assignTarget.id, assignSelection);
      if (!res.success) {
        setAssignError(res.error || 'Unable to update course assignments.');
        return;
      }
      const targetName = assignTarget.name;
      setAssignTarget(null);
      setBanner({
        type: 'success',
        text: `Course assignments updated for "${targetName}".`,
      });
      router.refresh();
    } catch {
      setAssignError('An unexpected error occurred. Please try again.');
    } finally {
      setAssignSaving(false);
    }
  };

  const handleConfirmStatusChange = async () => {
    if (!statusTarget) return;
    setStatusSaving(true);
    try {
      const res = await setInstructorActiveStatusAction(
        statusTarget.instructor.id,
        statusTarget.nextActive
      );
      if (!res.success) {
        setBanner({ type: 'error', text: res.error || 'Unable to update faculty status.' });
        setStatusTarget(null);
        return;
      }
      setBanner({
        type: 'success',
        text: `Faculty account for "${statusTarget.instructor.name}" has been ${
          statusTarget.nextActive ? 'activated' : 'deactivated'
        }.`,
      });
      setStatusTarget(null);
      router.refresh();
    } catch {
      setBanner({ type: 'error', text: 'Failed to update faculty status.' });
      setStatusTarget(null);
    } finally {
      setStatusSaving(false);
    }
  };

  const resetDeleteModal = () => {
    setDeleteTarget(null);
    setDeleteChecking(false);
    setDeleteEligible(false);
    setDeleteConfirmChecked(false);
    setDeleteBlockingReasons([]);
    setDeleteCheckFailed(false);
    setDeleteSaving(false);
    setDeleteDeactivating(false);
    setDeleteError(null);
  };

  const openDeleteModal = async (inst: InstructorViewRecord) => {
    if (deleteChecking) return;
    setDeleteTarget(inst);
    setDeleteError(null);
    setDeleteEligible(false);
    setDeleteConfirmChecked(false);
    setDeleteBlockingReasons([]);
    setDeleteCheckFailed(false);
    setDeleteChecking(true);
    setOpenMenuId(null);
    try {
      const check = await checkInstructorDeletionEligibilityAction(inst.id);
      const reasons = Array.isArray(check.blockingReasons) ? check.blockingReasons : [];
      setDeleteBlockingReasons(reasons);
      setDeleteEligible(check.eligible && reasons.length === 0);
      if (!check.eligible) {
        if (reasons.length === 0) {
          setDeleteCheckFailed(true);
          setDeleteError(
            check.error || 'Unable to verify deletion eligibility right now. Please try again.'
          );
        } else {
          setDeleteError(
            inst.isActive === false
              ? 'This instructor account is already inactive and cannot be permanently deleted because dependent records exist. All historical records are preserved.'
              : 'Permanent deletion is unavailable because dependent records exist. Deactivate the account instead to preserve historical data.'
          );
        }
      }
    } catch {
      setDeleteEligible(false);
      setDeleteBlockingReasons([]);
      setDeleteCheckFailed(true);
      setDeleteError('Unable to verify deletion eligibility right now. Please try again.');
    } finally {
      setDeleteChecking(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !deleteEligible || !deleteConfirmChecked || deleteSaving || deleteDeactivating) {
      return;
    }
    setDeleteSaving(true);
    setDeleteError(null);
    try {
      const res = await deleteAdminInstructorAction(deleteTarget.id);
      if (!res.success) {
        const reasons = Array.isArray(res.blockingReasons) ? res.blockingReasons : [];
        if (reasons.length > 0) {
          setDeleteEligible(false);
          setDeleteConfirmChecked(false);
          setDeleteBlockingReasons(reasons);
          setDeleteCheckFailed(false);
          setDeleteError(
            deleteTarget.isActive === false
              ? 'This instructor account is already inactive and cannot be permanently deleted because dependent records exist. All historical records are preserved.'
              : 'Permanent deletion is unavailable because dependent records exist. Deactivate the account instead to preserve historical data.'
          );
        } else {
          setDeleteError(res.error || 'Unable to delete instructor account.');
        }
        return;
      }
      const deletedName = deleteTarget.name;
      resetDeleteModal();
      setBanner({
        type: 'success',
        text: `Instructor "${deletedName}" was permanently deleted.`,
      });
      router.refresh();
    } catch {
      setDeleteError('An unexpected error occurred while deleting the instructor.');
    } finally {
      setDeleteSaving(false);
    }
  };

  const handleDeactivateFromDeleteModal = async () => {
    if (!deleteTarget || deleteDeactivating || deleteSaving || deleteTarget.isActive === false) {
      return;
    }
    setDeleteDeactivating(true);
    setDeleteError(null);
    try {
      const res = await setInstructorActiveStatusAction(deleteTarget.id, false);
      if (!res.success) {
        setDeleteError(res.error || 'Unable to deactivate faculty account. Please try again.');
        return;
      }
      const targetName = deleteTarget.name;
      resetDeleteModal();
      setBanner({
        type: 'success',
        text: `Faculty account for "${targetName}" has been deactivated. All historical records have been preserved.`,
      });
      router.refresh();
    } catch {
      setDeleteError('An unexpected error occurred while deactivating the account. Please try again.');
    } finally {
      setDeleteDeactivating(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header with prominent + Add Instructor action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[#D7E7ED]">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="w-2 h-2 rounded-full bg-[#0EA5B7]" />
            <span className="font-mono text-[11px] font-bold text-[#094860] uppercase tracking-wider">
              ACADEMIC GOVERNANCE
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#082734]">
            Instructor &amp; Faculty Management
          </h1>
          <p className="text-xs text-[#4C6670] mt-1">
            Directory of verified mentors, corporate educators, and assigned curriculum tracks.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-xl bg-[#094860] hover:bg-[#073649] text-white text-xs sm:text-sm font-bold shadow-xs transition-colors shrink-0 cursor-pointer"
        >
          <span aria-hidden="true">+</span>
          <span>Add Instructor</span>
        </button>
      </div>

      {/* Feedback Banner */}
      {banner && (
        <div
          role="status"
          className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-xs sm:text-sm ${
            banner.type === 'success'
              ? 'bg-[#E6F4F8] border-[#0EA5B7]/40 text-[#082734]'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-xs font-bold opacity-70 hover:opacity-100 cursor-pointer shrink-0"
            aria-label="Dismiss message"
          >
            &times;
          </button>
        </div>
      )}

      {/* Top Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-5 rounded-2xl bg-white border border-[#D7E7ED] shadow-xs">
          <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#556D76] block">
            Accredited Faculty
          </span>
          <span className="text-3xl font-extrabold text-[#082734] mt-1 block">
            {instructors.length}
          </span>
          <p className="text-xs text-[#4C6670] mt-1">
            {activeCount} active &middot; {instructors.length - activeCount} inactive
          </p>
        </div>

        <div className="p-5 rounded-2xl bg-white border border-[#D7E7ED] shadow-xs">
          <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#556D76] block">
            Assigned Specialized Tracks
          </span>
          <span className="text-3xl font-extrabold text-[#094860] mt-1 block">
            {courses.length}
          </span>
          <p className="text-xs text-[#4C6670] mt-1">
            Active curricula under faculty supervision
          </p>
        </div>

        <div className="p-5 rounded-2xl bg-white border border-[#D7E7ED] shadow-xs">
          <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#556D76] block">
            Quality Assurance Standard
          </span>
          <span className="text-2xl font-extrabold text-[#0EA5B7] mt-1 block">
            ISO 9001:2015
          </span>
          <p className="text-xs text-[#4C6670] mt-1">
            Rigorous pedagogy &amp; 1-on-1 practical lab mentor support
          </p>
        </div>
      </div>

      {/* Search & Status Filter Bar */}
      <div className="bg-white p-4 rounded-2xl border border-[#D7E7ED] shadow-xs flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 flex-1">
          <div className="relative w-full sm:max-w-md">
            <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#556D76]">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                />
              </svg>
            </span>
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search instructors by name, email, title, or specialization..."
              className="w-full pl-10 pr-4 py-2 text-xs rounded-xl border border-[#D7E7ED] bg-[#F3F8FA] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0EA5B7] focus:border-transparent transition-all"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
            aria-label="Filter faculty by status"
            className="px-3 py-2 text-xs rounded-xl border border-[#D7E7ED] bg-[#F3F8FA] text-[#082734] font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0EA5B7]"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active Only</option>
            <option value="inactive">Inactive Only</option>
          </select>
        </div>

        <div className="text-xs text-[#556D76] font-mono">
          Showing {filteredInstructors.length} of {instructors.length} faculty members
        </div>
      </div>

      {/* Instructor Cards Grid */}
      {filteredInstructors.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#D7E7ED] p-10 text-center">
          <p className="text-sm font-semibold text-[#082734]">No matching faculty members found.</p>
          <p className="text-xs text-[#4C6670] mt-1">
            Adjust your search filter or click &ldquo;+ Add Instructor&rdquo; to add a faculty profile.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {filteredInstructors.map((inst) => {
            const isActive = inst.isActive !== false;
            const isSelf = inst.id === currentAdminId;
            const assignedCourses = getAssignedCourses(inst, courses);
            const menuOpen = openMenuId === inst.id;

            return (
              <div
                key={inst.id}
                className="bg-white rounded-2xl border border-[#D7E7ED] p-6 shadow-xs hover:border-[#0EA5B7]/50 transition-all flex flex-col justify-between relative"
              >
                <div>
                  {/* Card Header + Consistent Actions */}
                  <div className="flex items-start justify-between gap-3 pb-4 border-b border-[#EBF6F9]">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#062C3C] to-[#094860] text-white flex items-center justify-center font-bold text-base shadow-xs shrink-0">
                        {inst.name.charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-bold text-base text-[#082734] truncate">
                            {inst.name}
                          </h3>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border ${
                              isActive
                                ? 'bg-[#E6F4F8] text-[#094860] border-[#0EA5B7]/30'
                                : 'bg-slate-100 text-slate-600 border-slate-200'
                            }`}
                          >
                            {isActive ? 'Active Faculty' : 'Inactive'}
                          </span>
                          {inst.role === 'admin' && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-amber-50 text-amber-800 border border-amber-200">
                              Admin
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-semibold text-[#094860] mt-0.5 truncate">
                          {inst.title}
                        </p>
                        <p className="text-[11px] text-[#556D76] font-mono truncate">
                          {inst.email}
                        </p>
                      </div>
                    </div>

                    {/* Action Controls */}
                    <div className="flex items-center gap-1.5 shrink-0 relative">
                      <button
                        type="button"
                        onClick={() => openEditModal(inst)}
                        className="px-2.5 py-1.5 rounded-lg border border-[#D7E7ED] bg-[#F3F8FA] hover:bg-[#E6F4F8] text-[11px] font-bold text-[#094860] transition-colors cursor-pointer"
                      >
                        Edit
                      </button>

                      <button
                        type="button"
                        onClick={() => setOpenMenuId(menuOpen ? null : inst.id)}
                        aria-haspopup="menu"
                        aria-expanded={menuOpen}
                        aria-label={`More actions for ${inst.name}`}
                        className="w-8 h-8 rounded-lg border border-[#D7E7ED] bg-white hover:bg-[#F3F8FA] text-[#082734] flex items-center justify-center cursor-pointer"
                      >
                        <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                          <circle cx="12" cy="5" r="1.75" />
                          <circle cx="12" cy="12" r="1.75" />
                          <circle cx="12" cy="19" r="1.75" />
                        </svg>
                      </button>

                      {menuOpen && (
                        <div
                          role="menu"
                          className="absolute right-0 top-9 z-30 w-52 rounded-xl border border-[#D7E7ED] bg-white shadow-lg py-1.5 text-xs"
                        >
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => openEditModal(inst)}
                            className="w-full text-left px-3.5 py-2 hover:bg-[#F3F8FA] text-[#082734] font-medium cursor-pointer"
                          >
                            Edit Profile
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => openAssignmentsModal(inst)}
                            className="w-full text-left px-3.5 py-2 hover:bg-[#F3F8FA] text-[#082734] font-medium cursor-pointer"
                          >
                            Manage Course Assignments
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setDetailsTarget(inst);
                              setOpenMenuId(null);
                            }}
                            className="w-full text-left px-3.5 py-2 hover:bg-[#F3F8FA] text-[#082734] font-medium cursor-pointer"
                          >
                            View Faculty Details
                          </button>
                          <div className="my-1 border-t border-[#EBF6F9]" />
                          <button
                            type="button"
                            role="menuitem"
                            disabled={isSelf && isActive}
                            onClick={() => {
                              setStatusTarget({ instructor: inst, nextActive: !isActive });
                              setOpenMenuId(null);
                            }}
                            className={`w-full text-left px-3.5 py-2 font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                              isActive
                                ? 'text-amber-700 hover:bg-amber-50'
                                : 'text-[#094860] hover:bg-[#E6F4F8]'
                            }`}
                          >
                            {isActive ? 'Deactivate Account' : 'Activate Account'}
                          </button>

                          {inst.role !== 'admin' && !isSelf && (
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => openDeleteModal(inst)}
                              className="w-full text-left px-3.5 py-2 font-semibold text-red-700 hover:bg-red-50 cursor-pointer"
                            >
                              Delete Instructor
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Bio */}
                  <div className="py-3.5 text-xs text-[#4C6670] leading-relaxed">
                    {inst.bio}
                  </div>

                  {/* Domain Expertise */}
                  <div className="py-2">
                    <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#556D76] block mb-1.5">
                      Domain Specializations
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {inst.expertise.length > 0 ? (
                        inst.expertise.map((exp) => (
                          <span
                            key={exp}
                            className="px-2.5 py-1 rounded-lg text-[10.5px] font-semibold bg-[#F3F8FA] text-[#082734] border border-[#D7E7ED]"
                          >
                            {exp}
                          </span>
                        ))
                      ) : (
                        <span className="text-[11px] text-[#556D76] italic">
                          No specializations listed.
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Assigned Courses */}
                <div className="mt-4 pt-4 border-t border-[#EBF6F9]">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#556D76]">
                      Assigned Courses ({assignedCourses.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => openAssignmentsModal(inst)}
                      className="text-[11px] font-bold text-[#094860] hover:underline cursor-pointer"
                    >
                      Manage Assignments &rarr;
                    </button>
                  </div>
                  {assignedCourses.length > 0 ? (
                    <div className="space-y-1.5">
                      {assignedCourses.slice(0, 3).map((c) => (
                        <div
                          key={c.id}
                          className="flex items-center justify-between text-xs p-2 rounded-xl bg-[#F3F8FA] border border-[#D7E7ED]/80"
                        >
                          <span className="font-semibold text-[#082734] truncate max-w-[240px]">
                            {c.title}
                          </span>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-[#E6F4F8] text-[#094860] border border-[#0EA5B7]/25">
                              ₹{c.price.toLocaleString('en-IN')}
                            </span>
                            <Link
                              href={`/admin/courses/${c.id}/edit`}
                              className="text-[11px] font-bold text-[#094860] hover:text-[#062C3C]"
                            >
                              Edit
                            </Link>
                          </div>
                        </div>
                      ))}
                      {assignedCourses.length > 3 && (
                        <button
                          type="button"
                          onClick={() => setDetailsTarget(inst)}
                          className="text-[10.5px] text-[#094860] hover:underline font-medium block pl-1 cursor-pointer"
                        >
                          + {assignedCourses.length - 3} more assigned courses
                        </button>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-[#556D76] italic">
                      No courses currently assigned. Click &ldquo;Manage Assignments&rdquo; to assign tracks.
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ADD / EDIT INSTRUCTOR MODAL */}
      {editorMode && (
        <div
          className="fixed inset-0 z-50 bg-[#062C3C]/50 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label={editorMode === 'create' ? 'Add Instructor' : 'Edit Instructor'}
        >
          <form
            onSubmit={handleSaveInstructor}
            className="bg-white rounded-2xl border border-[#D7E7ED] max-w-2xl w-full shadow-2xl overflow-hidden my-6"
          >
            <div className="px-6 py-4 border-b border-[#EBF6F9] flex items-center justify-between">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-[#082734]">
                  {editorMode === 'create' ? 'Add New Instructor' : 'Edit Faculty Profile'}
                </h2>
                <p className="text-xs text-[#4C6670] mt-0.5">
                  {editorMode === 'create'
                    ? 'Create an accredited faculty profile. The instructor sets their password via recovery/activation.'
                    : 'Update faculty profile details, specializations, status, and course assignments.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditorMode(null)}
                className="p-1.5 rounded-lg text-[#556D76] hover:bg-[#F3F8FA] cursor-pointer"
                aria-label="Close modal"
              >
                &times;
              </button>
            </div>

            <div className="p-6 space-y-4 max-h-[70vh] overflow-y-auto">
              {formError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700" role="alert">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-[#4C6670] mb-1">
                    Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                    placeholder="e.g., Dr. Anita Rao"
                    className="w-full h-10 px-3 rounded-xl border border-[#D7E7ED] bg-[#F3F8FA] focus:bg-white text-xs text-[#082734] focus:outline-none focus:ring-2 focus:ring-[#0EA5B7]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-[#4C6670] mb-1">
                    Email Address *
                  </label>
                  <input
                    type="email"
                    required
                    value={form.email}
                    onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                    placeholder="faculty@ysminfotech.com"
                    className="w-full h-10 px-3 rounded-xl border border-[#D7E7ED] bg-[#F3F8FA] focus:bg-white text-xs text-[#082734] focus:outline-none focus:ring-2 focus:ring-[#0EA5B7]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-[#4C6670] mb-1">
                    Professional Designation *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.title}
                    onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                    placeholder="e.g., Principal Data Architect"
                    className="w-full h-10 px-3 rounded-xl border border-[#D7E7ED] bg-[#F3F8FA] focus:bg-white text-xs text-[#082734] focus:outline-none focus:ring-2 focus:ring-[#0EA5B7]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-[#4C6670] mb-1">
                    Account Status
                  </label>
                  <select
                    value={form.isActive ? 'active' : 'inactive'}
                    onChange={(e) => setForm((p) => ({ ...p, isActive: e.target.value === 'active' }))}
                    disabled={editorMode === 'edit' && editingId === currentAdminId}
                    className="w-full h-10 px-3 rounded-xl border border-[#D7E7ED] bg-[#F3F8FA] focus:bg-white text-xs text-[#082734] focus:outline-none focus:ring-2 focus:ring-[#0EA5B7] disabled:opacity-60"
                  >
                    <option value="active">Active Faculty</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#4C6670] mb-1">
                  Faculty Description / Biography
                </label>
                <textarea
                  rows={3}
                  value={form.bio}
                  onChange={(e) => setForm((p) => ({ ...p, bio: e.target.value }))}
                  placeholder="Industry experience, enterprise deployments, and teaching focus..."
                  className="w-full px-3 py-2 rounded-xl border border-[#D7E7ED] bg-[#F3F8FA] focus:bg-white text-xs text-[#082734] focus:outline-none focus:ring-2 focus:ring-[#0EA5B7]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#4C6670] mb-1">
                  Domain Specializations (comma-separated)
                </label>
                <input
                  type="text"
                  value={form.expertiseText}
                  onChange={(e) => setForm((p) => ({ ...p, expertiseText: e.target.value }))}
                  placeholder="Azure DevOps, Databricks, SQL, Generative AI"
                  className="w-full h-10 px-3 rounded-xl border border-[#D7E7ED] bg-[#F3F8FA] focus:bg-white text-xs text-[#082734] focus:outline-none focus:ring-2 focus:ring-[#0EA5B7]"
                />
              </div>

              <div>
                <span className="block text-[11px] font-bold uppercase tracking-wider text-[#4C6670] mb-2">
                  Assigned Courses ({form.assignedCourseIds.length})
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto rounded-xl border border-[#D7E7ED] bg-[#F3F8FA] p-3">
                  {courses.map((course) => {
                    const checked = form.assignedCourseIds.includes(course.id);
                    return (
                      <label
                        key={course.id}
                        className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs cursor-pointer transition-colors ${
                          checked
                            ? 'bg-[#E6F4F8] border-[#0EA5B7] text-[#082734] font-semibold'
                            : 'bg-white border-[#D7E7ED] text-[#4C6670]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleFormCourse(course.id)}
                          className="accent-[#094860]"
                        />
                        <span className="truncate">{course.title}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-[#EBF6F9] bg-[#F3F8FA] flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setEditorMode(null)}
                disabled={saving}
                className="h-9 px-4 rounded-xl border border-[#D7E7ED] bg-white text-xs font-semibold text-[#4C6670] hover:bg-[#F3F8FA] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-9 px-5 rounded-xl bg-[#094860] hover:bg-[#073649] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                {saving
                  ? 'Saving...'
                  : editorMode === 'create'
                  ? 'Create Instructor'
                  : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MANAGE COURSE ASSIGNMENTS MODAL */}
      {assignTarget && (
        <div
          className="fixed inset-0 z-50 bg-[#062C3C]/50 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label="Manage Course Assignments"
        >
          <div className="bg-white rounded-2xl border border-[#D7E7ED] max-w-xl w-full shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#EBF6F9] flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-[#082734]">Manage Course Assignments</h2>
                <p className="text-xs text-[#4C6670] mt-0.5">
                  {assignTarget.name} &middot; {assignSelection.length} selected
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAssignTarget(null)}
                className="p-1.5 rounded-lg text-[#556D76] hover:bg-[#F3F8FA] cursor-pointer"
                aria-label="Close modal"
              >
                &times;
              </button>
            </div>

            <div className="p-6 space-y-3 max-h-[60vh] overflow-y-auto">
              {assignError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700" role="alert">
                  {assignError}
                </div>
              )}
              <p className="text-[11px] text-[#556D76]">
                Courses unchecked below will be safely reassigned to Academic Administration.
              </p>
              <div className="space-y-1.5">
                {courses.map((course) => {
                  const checked = assignSelection.includes(course.id);
                  return (
                    <label
                      key={course.id}
                      className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-xs cursor-pointer transition-colors ${
                        checked
                          ? 'bg-[#E6F4F8] border-[#0EA5B7] text-[#082734] font-semibold'
                          : 'bg-[#F3F8FA] border-[#D7E7ED] text-[#4C6670]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleAssignCourse(course.id)}
                          className="accent-[#094860]"
                        />
                        <span className="truncate">{course.title}</span>
                      </span>
                      <span className="text-[10px] text-[#556D76] shrink-0 truncate max-w-[140px]">
                        {course.instructorName}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="px-6 py-4 border-t border-[#EBF6F9] bg-[#F3F8FA] flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setAssignTarget(null)}
                disabled={assignSaving}
                className="h-9 px-4 rounded-xl border border-[#D7E7ED] bg-white text-xs font-semibold text-[#4C6670] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveAssignments}
                disabled={assignSaving}
                className="h-9 px-5 rounded-xl bg-[#094860] hover:bg-[#073649] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                {assignSaving ? 'Saving...' : 'Save Assignments'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VIEW FACULTY DETAILS MODAL */}
      {detailsTarget && (
        <div
          className="fixed inset-0 z-50 bg-[#062C3C]/50 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label="Faculty Details"
        >
          <div className="bg-white rounded-2xl border border-[#D7E7ED] max-w-xl w-full shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#EBF6F9] flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-[#082734]">{detailsTarget.name}</h2>
                <p className="text-xs font-semibold text-[#094860]">{detailsTarget.title}</p>
              </div>
              <button
                type="button"
                onClick={() => setDetailsTarget(null)}
                className="p-1.5 rounded-lg text-[#556D76] hover:bg-[#F3F8FA] cursor-pointer"
                aria-label="Close modal"
              >
                &times;
              </button>
            </div>
            <div className="p-6 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 rounded-xl bg-[#F3F8FA] border border-[#D7E7ED]">
                  <span className="text-[10px] font-mono uppercase text-[#556D76] block">Email</span>
                  <span className="font-mono text-[#082734] break-all">{detailsTarget.email}</span>
                </div>
                <div className="p-3 rounded-xl bg-[#F3F8FA] border border-[#D7E7ED]">
                  <span className="text-[10px] font-mono uppercase text-[#556D76] block">Status</span>
                  <span className="font-bold text-[#094860]">
                    {detailsTarget.isActive !== false ? 'Active Faculty' : 'Inactive'}
                  </span>
                </div>
              </div>
              <div>
                <span className="text-[10px] font-mono font-bold uppercase text-[#556D76] block mb-1">
                  Biography
                </span>
                <p className="text-[#4C6670] leading-relaxed">{detailsTarget.bio}</p>
              </div>
              <div>
                <span className="text-[10px] font-mono font-bold uppercase text-[#556D76] block mb-1.5">
                  Domain Specializations
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {detailsTarget.expertise.map((exp) => (
                    <span
                      key={exp}
                      className="px-2.5 py-1 rounded-lg text-[10.5px] font-semibold bg-[#F3F8FA] text-[#082734] border border-[#D7E7ED]"
                    >
                      {exp}
                    </span>
                  ))}
                </div>
              </div>
              <div>
                <span className="text-[10px] font-mono font-bold uppercase text-[#556D76] block mb-1.5">
                  Assigned Courses ({getAssignedCourses(detailsTarget, courses).length})
                </span>
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {getAssignedCourses(detailsTarget, courses).map((c) => (
                    <div
                      key={c.id}
                      className="flex items-center justify-between p-2 rounded-lg bg-[#F3F8FA] border border-[#D7E7ED]"
                    >
                      <span className="font-semibold text-[#082734]">{c.title}</span>
                      <Link
                        href={`/admin/courses/${c.id}/edit`}
                        className="text-[11px] font-bold text-[#094860] hover:underline"
                      >
                        Edit Course
                      </Link>
                    </div>
                  ))}
                </div>
              </div>
            </div>
            <div className="px-6 py-3.5 border-t border-[#EBF6F9] bg-[#F3F8FA] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  const inst = detailsTarget;
                  setDetailsTarget(null);
                  openEditModal(inst);
                }}
                className="h-9 px-4 rounded-xl bg-[#094860] hover:bg-[#073649] text-white text-xs font-bold cursor-pointer"
              >
                Edit Profile
              </button>
              <button
                type="button"
                onClick={() => setDetailsTarget(null)}
                className="h-9 px-4 rounded-xl border border-[#D7E7ED] bg-white text-xs font-semibold text-[#4C6670] cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ACTIVATE / DEACTIVATE CONFIRMATION MODAL */}
      {statusTarget && (
        <div
          className="fixed inset-0 z-50 bg-[#062C3C]/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm faculty status change"
        >
          <div className="bg-white rounded-2xl border border-[#D7E7ED] max-w-md w-full p-6 shadow-2xl space-y-4">
            <h2 className="text-base font-bold text-[#082734]">
              {statusTarget.nextActive ? 'Activate Faculty Account?' : 'Deactivate Faculty Account?'}
            </h2>
            <p className="text-xs text-[#4C6670] leading-relaxed">
              {statusTarget.nextActive
                ? `Reactivating ${statusTarget.instructor.name} will restore their faculty portal access.`
                : `Deactivating ${statusTarget.instructor.name} will immediately revoke active sessions while preserving their profile and course history. No data will be deleted.`}
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setStatusTarget(null)}
                disabled={statusSaving}
                className="h-9 px-4 rounded-xl border border-[#D7E7ED] bg-white text-xs font-semibold text-[#4C6670] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmStatusChange}
                disabled={statusSaving}
                className={`h-9 px-5 rounded-xl text-white text-xs font-bold disabled:opacity-50 cursor-pointer ${
                  statusTarget.nextActive
                    ? 'bg-[#094860] hover:bg-[#073649]'
                    : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                {statusSaving
                  ? 'Updating...'
                  : statusTarget.nextActive
                  ? 'Confirm Activate'
                  : 'Confirm Deactivate'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* DELETE INSTRUCTOR CONFIRMATION MODAL */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-[#062C3C]/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Delete Instructor Permanently?"
        >
          <div className="bg-white rounded-2xl border border-[#D7E7ED] max-w-md w-full p-6 shadow-2xl space-y-4">
            <div>
              <h2 className="text-base font-bold text-red-700">Delete Instructor Permanently?</h2>
              <p className="text-xs text-[#4C6670] mt-1 leading-relaxed">
                This permanently removes the instructor account only if no dependent academic,
                financial, or audit records exist. This action cannot be undone.
              </p>
            </div>

            <div className="rounded-xl border border-[#D7E7ED] bg-[#F3F8FA] p-3.5 text-xs space-y-1.5">
              <div className="flex justify-between gap-2">
                <span className="text-[#556D76]">Full Name</span>
                <span className="font-bold text-[#082734] truncate">{deleteTarget.name}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#556D76]">Email</span>
                <span className="font-mono text-[#082734] truncate">{deleteTarget.email}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#556D76]">Account Status</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border ${
                    deleteTarget.isActive !== false
                      ? 'bg-[#E6F4F8] text-[#094860] border-[#0EA5B7]/30'
                      : 'bg-slate-100 text-slate-600 border-slate-200'
                  }`}
                >
                  {deleteTarget.isActive !== false ? 'Active Faculty' : 'Inactive'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#556D76]">Assigned Courses</span>
                <span className="font-bold text-[#094860]">
                  {getAssignedCourses(deleteTarget, courses).length}
                </span>
              </div>
            </div>

            {deleteChecking && (
              <div
                className="flex items-center gap-2.5 rounded-xl border border-[#D7E7ED] bg-[#F3F8FA] px-3.5 py-2.5 text-xs text-[#4C6670]"
                role="status"
                aria-live="polite"
              >
                <span
                  className="inline-block w-3.5 h-3.5 rounded-full border-2 border-[#0EA5B7] border-t-transparent animate-spin shrink-0"
                  aria-hidden="true"
                />
                <span>Checking dependent academic, financial, and audit records...</span>
              </div>
            )}

            {!deleteChecking && deleteBlockingReasons.length > 0 && (
              <div
                className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-xs text-red-900 space-y-2 leading-relaxed"
                role="alert"
              >
                <p className="font-semibold">
                  {deleteTarget.isActive === false
                    ? 'Permanent deletion is blocked. This account is already inactive, preserving all historical records.'
                    : 'Permanent deletion is blocked because dependent records exist. Deactivate the account instead to preserve historical data.'}
                </p>
                <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-red-800">
                  {deleteBlockingReasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              </div>
            )}

            {!deleteChecking && deleteError && deleteBlockingReasons.length === 0 && (
              <div
                className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800 leading-relaxed"
                role="alert"
              >
                {deleteError}
              </div>
            )}

            {!deleteChecking && deleteEligible && (
              <label className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2.5 text-xs text-[#082734] cursor-pointer">
                <input
                  type="checkbox"
                  checked={deleteConfirmChecked}
                  disabled={deleteSaving}
                  onChange={(e) => setDeleteConfirmChecked(e.target.checked)}
                  className="mt-0.5 accent-red-600 shrink-0"
                />
                <span>
                  I understand this permanently removes <strong>{deleteTarget.name}</strong> and
                  cannot be undone.
                </span>
              </label>
            )}

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={resetDeleteModal}
                disabled={deleteChecking || deleteSaving || deleteDeactivating}
                className="h-9 px-4 rounded-xl border border-[#D7E7ED] bg-white text-xs font-semibold text-[#4C6670] hover:bg-[#F3F8FA] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {deleteChecking || deleteEligible ? 'Cancel' : 'Close'}
              </button>

              {!deleteChecking && deleteEligible && (
                <button
                  type="button"
                  onClick={handleConfirmDelete}
                  disabled={!deleteConfirmChecked || deleteSaving}
                  className="h-9 px-5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {deleteSaving ? 'Deleting...' : 'Delete Permanently'}
                </button>
              )}

              {!deleteChecking &&
                !deleteEligible &&
                deleteCheckFailed &&
                deleteBlockingReasons.length === 0 && (
                  <button
                    type="button"
                    onClick={() => openDeleteModal(deleteTarget)}
                    disabled={deleteDeactivating}
                    className="h-9 px-5 rounded-xl bg-[#094860] hover:bg-[#073649] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                  >
                    Retry Check
                  </button>
                )}

              {!deleteChecking &&
                !deleteEligible &&
                deleteBlockingReasons.length > 0 &&
                deleteTarget.isActive !== false && (
                  <button
                    type="button"
                    onClick={handleDeactivateFromDeleteModal}
                    disabled={deleteDeactivating}
                    className="h-9 px-5 rounded-xl bg-[#094860] hover:bg-[#073649] text-white text-xs font-bold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                  >
                    {deleteDeactivating ? 'Deactivating...' : 'Deactivate Account'}
                  </button>
                )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
