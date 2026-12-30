'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  createPlacementAction,
  deletePlacementAction,
  togglePlacementStatusAction,
  updatePlacementAction,
  updatePlacementOrderAction,
  type PlacementFormInput,
} from '@/app/actions/admin-placements';
import { PlacementCard } from '@/components/PlacementCard';
import { PlacementCandidatePhoto } from '@/components/placements/PlacementCandidatePhoto';
import dynamic from 'next/dynamic';
import type { EditorKind } from '@/components/admin/PlacementImageEditorModal';

const PlacementImageEditorModal = dynamic(
  () =>
    import('@/components/admin/PlacementImageEditorModal').then(
      (mod) => mod.PlacementImageEditorModal
    ),
  {
    ssr: false,
    loading: () => (
      <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl border border-[#E3ECEA] px-6 py-4 text-sm font-semibold text-[#071B1C]">
          Loading image editor…
        </div>
      </div>
    ),
  }
);
import { cleanupUnusedPlacementAssetsAction } from '@/app/actions/admin-placements';
import type {
  AdminPlacementProfile,
  PlacementCourseOption,
} from '@/lib/placements/placement-queries';

interface AdminPlacementsClientProps {
  initialProfiles: AdminPlacementProfile[];
  courses: PlacementCourseOption[];
  counts: { total: number; published: number; draft: number };
  migrationPending: boolean;
}

const EMPTY_FORM: PlacementFormInput = {
  candidateName: '',
  candidateImageUrl: '',
  candidateLocation: '',
  companyName: '',
  companyLogoUrl: '',
  jobTitle: '',
  employmentType: 'Full-Time',
  courseId: '',
  placementDate: new Date().toISOString().slice(0, 10),
  courseCompletionDate: '',
  testimonial: '',
  linkedinUrl: '',
  isFeatured: false,
  displayOrder: 0,
  consentConfirmed: false,
  status: 'draft',
};

export function AdminPlacementsClient({
  initialProfiles,
  courses,
  counts,
  migrationPending,
}: AdminPlacementsClientProps) {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [courseFilter, setCourseFilter] = useState('all');
  const [yearFilter, setYearFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'published' | 'draft'>('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<PlacementFormInput>({
    ...EMPTY_FORM,
    courseId: courses[0]?.id || '',
  });
  const [uploadingKind, setUploadingKind] = useState<'candidate' | 'logo' | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );
  const [deleteTarget, setDeleteTarget] = useState<AdminPlacementProfile | null>(null);
  const [orderEdits, setOrderEdits] = useState<Record<string, number>>({});
  const [previewMode, setPreviewMode] = useState<'card' | 'slider'>('slider');
  const [pendingTempUrls, setPendingTempUrls] = useState<string[]>([]);
  const [editorState, setEditorState] = useState<{
    open: boolean;
    kind: EditorKind;
    sourceUrl: string;
    originalFileSize: number | null;
    isObjectUrl: boolean;
  } | null>(null);

  const years = useMemo(() => {
    const ys = Array.from(new Set(initialProfiles.map((p) => p.placementYear)));
    return ys.sort((a, b) => b - a);
  }, [initialProfiles]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return initialProfiles.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (courseFilter !== 'all' && p.courseId !== courseFilter) return false;
      if (yearFilter !== 'all' && String(p.placementYear) !== yearFilter) return false;
      if (q) {
        const hay = `${p.candidateName} ${p.companyName} ${p.jobTitle} ${p.courseTitle}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [initialProfiles, search, statusFilter, courseFilter, yearFilter]);

  const derivedYear = form.placementDate
    ? Number(form.placementDate.slice(0, 4)) || new Date().getFullYear()
    : new Date().getFullYear();

  const selectedCourseTitle =
    courses.find((c) => c.id === form.courseId)?.title || 'Selected Training Program';

  const openCreateModal = () => {
    setEditingId(null);
    setForm({
      ...EMPTY_FORM,
      courseId: courses[0]?.id || '',
    });
    setPendingTempUrls([]);
    setFeedback(null);
    setModalOpen(true);
  };

  const openEditModal = (p: AdminPlacementProfile) => {
    setEditingId(p.id);
    setForm({
      candidateName: p.candidateName,
      candidateImageUrl: p.candidateImageUrl,
      candidateLocation: p.candidateLocation || '',
      companyName: p.companyName,
      companyLogoUrl: p.companyLogoUrl || '',
      jobTitle: p.jobTitle,
      employmentType: p.employmentType || '',
      courseId: p.courseId,
      placementDate: p.placementDate,
      courseCompletionDate: p.courseCompletionDate || '',
      testimonial: p.testimonial || '',
      linkedinUrl: p.linkedinUrl || '',
      isFeatured: p.isFeatured,
      displayOrder: p.displayOrder,
      consentConfirmed: p.consentConfirmed,
      status: p.status,
    });
    setPendingTempUrls([]);
    setFeedback(null);
    setModalOpen(true);
  };

  const closeFormModal = async () => {
    setModalOpen(false);
    if (pendingTempUrls.length > 0) {
      await cleanupUnusedPlacementAssetsAction(pendingTempUrls).catch(() => {});
      setPendingTempUrls([]);
    }
  };

  const handleSelectFileForEditor = (
    e: React.ChangeEvent<HTMLInputElement>,
    kind: EditorKind
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setFeedback({
        type: 'error',
        message: 'Only JPEG, PNG, and WebP images are permitted. SVG uploads are disabled.',
      });
      return;
    }

    setFeedback(null);
    const objectUrl = URL.createObjectURL(file);
    setEditorState({
      open: true,
      kind,
      sourceUrl: objectUrl,
      originalFileSize: file.size,
      isObjectUrl: true,
    });
  };

  const handleRecropExisting = (kind: EditorKind) => {
    const existingUrl = kind === 'candidate' ? form.candidateImageUrl : form.companyLogoUrl;
    if (!existingUrl) return;
    setFeedback(null);
    setEditorState({
      open: true,
      kind,
      sourceUrl: existingUrl,
      originalFileSize: null,
      isObjectUrl: false,
    });
  };

  const handleEditorCancel = () => {
    if (editorState?.isObjectUrl && editorState.sourceUrl) {
      URL.revokeObjectURL(editorState.sourceUrl);
    }
    setEditorState(null);
  };

  const handleEditorApply = async (editedFile: File) => {
    if (!editorState) return;
    const kind = editorState.kind;
    setUploadingKind(kind);
    setFeedback(null);
    try {
      const fd = new FormData();
      fd.append('file', editedFile);
      fd.append('kind', kind);
      const res = await fetch('/api/admin/placements/upload', {
        method: 'POST',
        body: fd,
      });
      const data = (await res.json()) as { success?: boolean; publicUrl?: string; error?: string };
      if (!res.ok || !data.publicUrl) {
        throw new Error(data.error || 'Image upload failed.');
      }
      setPendingTempUrls((prev) => [...prev, data.publicUrl!]);
      setForm((prev) =>
        kind === 'candidate'
          ? { ...prev, candidateImageUrl: data.publicUrl! }
          : { ...prev, companyLogoUrl: data.publicUrl! }
      );
      if (editorState.isObjectUrl && editorState.sourceUrl) {
        URL.revokeObjectURL(editorState.sourceUrl);
      }
      setEditorState(null);
    } finally {
      setUploadingKind(null);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const res = editingId
        ? await updatePlacementAction(editingId, form)
        : await createPlacementAction(form);
      if (!res.success) {
        setFeedback({ type: 'error', message: res.error || 'Failed to save placement profile.' });
        return;
      }
      const unusedTemp = pendingTempUrls.filter(
        (u) => u !== form.candidateImageUrl && u !== form.companyLogoUrl
      );
      if (unusedTemp.length > 0) {
        await cleanupUnusedPlacementAssetsAction(unusedTemp).catch(() => {});
      }
      setPendingTempUrls([]);
      setModalOpen(false);
      setFeedback({
        type: 'success',
        message: editingId ? 'Placement profile updated.' : 'Placement profile created.',
      });
      router.refresh();
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (p: AdminPlacementProfile) => {
    const next = p.status === 'published' ? 'draft' : 'published';
    const res = await togglePlacementStatusAction(p.id, next);
    if (!res.success) {
      setFeedback({ type: 'error', message: res.error || 'Failed to update status.' });
    } else {
      setFeedback({
        type: 'success',
        message: `${p.candidateName} marked as ${next}.`,
      });
      router.refresh();
    }
  };

  const handleSaveOrder = async (p: AdminPlacementProfile) => {
    const nextOrder = orderEdits[p.id] ?? p.displayOrder;
    const res = await updatePlacementOrderAction(p.id, nextOrder);
    if (!res.success) {
      setFeedback({ type: 'error', message: res.error || 'Failed to update display order.' });
    } else {
      setFeedback({ type: 'success', message: `Display order updated for ${p.candidateName}.` });
      router.refresh();
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const res = await deletePlacementAction(deleteTarget.id);
    if (!res.success) {
      setFeedback({ type: 'error', message: res.error || 'Failed to delete profile.' });
    } else {
      setFeedback({ type: 'success', message: `Deleted ${deleteTarget.candidateName}.` });
      setDeleteTarget(null);
      router.refresh();
    }
  };

  return (
    <div className="space-y-6">
      {migrationPending && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Pending database migration: apply{' '}
          <code className="font-mono font-semibold">
            supabase/migrations/20261224000004_placement_profiles.sql
          </code>{' '}
          to enable live placement profile storage.
        </div>
      )}

      {feedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-sm ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-red-200 bg-red-50 text-red-700'
          }`}
        >
          {feedback.message}
        </div>
      )}

      {/* KPI Strip + Primary CTA */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="grid grid-cols-3 gap-4 flex-1 max-w-xl">
          <div className="bg-white border border-[#E3ECEA] rounded-xl p-4">
            <span className="text-xs font-medium text-[#586765] block">Total Profiles</span>
            <span className="text-2xl font-bold text-[#071B1C] mt-1 block">{counts.total}</span>
          </div>
          <div className="bg-white border border-[#E3ECEA] rounded-xl p-4">
            <span className="text-xs font-medium text-[#586765] block">Published</span>
            <span className="text-2xl font-bold text-[#176B68] mt-1 block">{counts.published}</span>
          </div>
          <div className="bg-white border border-[#E3ECEA] rounded-xl p-4">
            <span className="text-xs font-medium text-[#586765] block">Drafts</span>
            <span className="text-2xl font-bold text-[#102B46] mt-1 block">{counts.draft}</span>
          </div>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="px-5 py-2.5 rounded-xl bg-[#102B46] text-white text-sm font-semibold hover:bg-[#176B68] transition-colors cursor-pointer self-start lg:self-auto"
        >
          Add Placement Profile
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white border border-[#E3ECEA] rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search candidate, company, role..."
          className="px-3 py-2 rounded-lg border border-[#E3ECEA] text-sm text-[#071B1C] focus:outline-hidden focus:ring-2 focus:ring-[#16B6B8]"
        />
        <select
          value={courseFilter}
          onChange={(e) => setCourseFilter(e.target.value)}
          className="px-3 py-2 rounded-lg border border-[#E3ECEA] text-sm text-[#071B1C] bg-white"
        >
          <option value="all">All Courses</option>
          {courses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </select>
        <select
          value={yearFilter}
          onChange={(e) => setYearFilter(e.target.value)}
          className="px-3 py-2 rounded-lg border border-[#E3ECEA] text-sm text-[#071B1C] bg-white"
        >
          <option value="all">All Years</option>
          {years.map((y) => (
            <option key={y} value={String(y)}>
              {y}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | 'published' | 'draft')}
          className="px-3 py-2 rounded-lg border border-[#E3ECEA] text-sm text-[#071B1C] bg-white"
        >
          <option value="all">All Statuses</option>
          <option value="published">Published</option>
          <option value="draft">Draft</option>
        </select>
      </div>

      {/* Table */}
      <div className="bg-white border border-[#E3ECEA] rounded-xl overflow-x-auto">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#586765]">
            No placement profiles match the selected filters.
          </div>
        ) : (
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-[#E3ECEA] bg-[#F8FAFA] text-xs font-semibold text-[#586765]">
                <th className="py-3 px-4">Candidate</th>
                <th className="py-3 px-4">Company & Role</th>
                <th className="py-3 px-4">Course & Year</th>
                <th className="py-3 px-4">Order</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0F4F3]">
              {filtered.map((p) => (
                <tr key={p.id} className="hover:bg-[#FAF8F4]/60">
                  <td className="py-3.5 px-4">
                    <div className="font-semibold text-[#071B1C]">{p.candidateName}</div>
                    {p.candidateLocation && (
                      <div className="text-xs text-[#586765]">{p.candidateLocation}</div>
                    )}
                  </td>
                  <td className="py-3.5 px-4">
                    <div className="font-semibold text-[#102B46]">{p.companyName}</div>
                    <div className="text-xs text-[#176B68]">{p.jobTitle}</div>
                  </td>
                  <td className="py-3.5 px-4">
                    <div className="text-[#071B1C]">{p.courseTitle}</div>
                    <div className="text-xs text-[#586765]">
                      {p.placementDate} ({p.placementYear})
                    </div>
                  </td>
                  <td className="py-3.5 px-4">
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        value={orderEdits[p.id] ?? p.displayOrder}
                        onChange={(e) =>
                          setOrderEdits((prev) => ({
                            ...prev,
                            [p.id]: Number(e.target.value),
                          }))
                        }
                        className="w-16 px-2 py-1 rounded border border-[#E3ECEA] text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => handleSaveOrder(p)}
                        className="px-2 py-1 rounded border border-[#E3ECEA] text-xs font-medium hover:bg-[#F8FAFA] cursor-pointer"
                      >
                        Save
                      </button>
                    </div>
                  </td>
                  <td className="py-3.5 px-4">
                    <div className="flex flex-col items-start gap-1">
                      <button
                        type="button"
                        onClick={() => handleToggleStatus(p)}
                        className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold cursor-pointer ${
                          p.status === 'published'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-slate-100 text-slate-700 border border-slate-200'
                        }`}
                      >
                        {p.status === 'published' ? 'Published' : 'Draft'}
                      </button>
                      <span className="text-[11px] text-[#586765]">
                        {p.consentConfirmed ? 'Consent recorded' : 'Consent pending'}
                      </span>
                    </div>
                  </td>
                  <td className="py-3.5 px-4 text-right space-x-2 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => openEditModal(p)}
                      className="px-3 py-1.5 rounded-lg border border-[#E3ECEA] text-xs font-semibold text-[#102B46] hover:bg-[#F8FAFA] cursor-pointer"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(p)}
                      className="px-3 py-1.5 rounded-lg border border-red-200 text-xs font-semibold text-red-700 hover:bg-red-50 cursor-pointer"
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Create / Edit Modal with Live Public Card Preview */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-[#E3ECEA] w-full max-w-5xl max-h-[90vh] overflow-y-auto p-6 shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-[#E3ECEA] mb-6">
              <h2 className="text-lg font-bold text-[#071B1C]">
                {editingId ? 'Edit Placement Profile' : 'Add Placement Profile'}
              </h2>
              <button
                type="button"
                onClick={closeFormModal}
                className="text-sm font-semibold text-[#586765] hover:text-[#071B1C] cursor-pointer"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
              <form onSubmit={handleSave} className="lg:col-span-7 space-y-5">
                {/* Candidate details */}
                <fieldset className="space-y-3">
                  <legend className="text-xs font-bold uppercase tracking-wider text-[#176B68]">
                    Candidate Details
                  </legend>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#071B1C] mb-1">
                        Candidate Full Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={form.candidateName}
                        onChange={(e) => setForm({ ...form, candidateName: e.target.value })}
                        className="w-full px-3 py-2 rounded-lg border border-[#E3ECEA] text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#071B1C] mb-1">
                        Candidate Location
                      </label>
                      <input
                        type="text"
                        value={form.candidateLocation || ''}
                        onChange={(e) => setForm({ ...form, candidateLocation: e.target.value })}
                        placeholder="e.g., Hyderabad, India"
                        className="w-full px-3 py-2 rounded-lg border border-[#E3ECEA] text-sm"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#071B1C] mb-1">
                      Candidate Photograph * (JPEG, PNG, WebP — maximum 1 MB)
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={(e) => handleSelectFileForEditor(e, 'candidate')}
                        className="text-xs file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-[#E3ECEA] file:bg-[#F8FAFA] file:font-semibold"
                      />
                      {form.candidateImageUrl && (
                        <button
                          type="button"
                          onClick={() => handleRecropExisting('candidate')}
                          className="px-3 py-1.5 rounded-lg border border-[#176B68] text-xs font-semibold text-[#176B68] hover:bg-[#EBF7F5] cursor-pointer"
                        >
                          Edit Image
                        </button>
                      )}
                      {uploadingKind === 'candidate' && (
                        <span className="text-xs text-[#176B68]">Uploading...</span>
                      )}
                    </div>
                    <p className="mt-1 text-[11px] text-[#586765]">
                      Images larger than 1 MB are compressed automatically and uploaded only when the final file is within the 1 MB limit.
                    </p>
                    <input
                      type="text"
                      required
                      readOnly
                      value={form.candidateImageUrl}
                      placeholder="Select a photograph to open the crop & image editor"
                      className="mt-2 w-full px-3 py-2 rounded-lg border border-[#E3ECEA] bg-[#F8FAFA] text-xs text-[#586765]"
                    />
                  </div>
                </fieldset>

                {/* Employment details */}
                <fieldset className="space-y-3 pt-3 border-t border-[#F0F4F3]">
                  <legend className="text-xs font-bold uppercase tracking-wider text-[#176B68]">
                    Employment Details
                  </legend>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#071B1C] mb-1">
                        Company Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={form.companyName}
                        onChange={(e) => setForm({ ...form, companyName: e.target.value })}
                        className="w-full px-3 py-2 rounded-lg border border-[#E3ECEA] text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#071B1C] mb-1">
                        Job Designation *
                      </label>
                      <input
                        type="text"
                        required
                        value={form.jobTitle}
                        onChange={(e) => setForm({ ...form, jobTitle: e.target.value })}
                        className="w-full px-3 py-2 rounded-lg border border-[#E3ECEA] text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#071B1C] mb-1">
                        Employment Type
                      </label>
                      <input
                        type="text"
                        value={form.employmentType || ''}
                        onChange={(e) => setForm({ ...form, employmentType: e.target.value })}
                        placeholder="Full-Time, Contract, Internship"
                        className="w-full px-3 py-2 rounded-lg border border-[#E3ECEA] text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#071B1C] mb-1">
                        Placement Date * (Derived Year: {derivedYear})
                      </label>
                      <input
                        type="date"
                        required
                        value={form.placementDate}
                        onChange={(e) => setForm({ ...form, placementDate: e.target.value })}
                        className="w-full px-3 py-2 rounded-lg border border-[#E3ECEA] text-sm"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#071B1C] mb-1">
                      Company Logo (Optional — JPEG, PNG, WebP — maximum 1 MB)
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={(e) => handleSelectFileForEditor(e, 'logo')}
                        className="text-xs file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-[#E3ECEA] file:bg-[#F8FAFA] file:font-semibold"
                      />
                      {form.companyLogoUrl && (
                        <button
                          type="button"
                          onClick={() => handleRecropExisting('logo')}
                          className="px-3 py-1.5 rounded-lg border border-[#176B68] text-xs font-semibold text-[#176B68] hover:bg-[#EBF7F5] cursor-pointer"
                        >
                          Edit Image
                        </button>
                      )}
                      {uploadingKind === 'logo' && (
                        <span className="text-xs text-[#176B68]">Uploading...</span>
                      )}
                    </div>
                    <p className="mt-1 text-[11px] text-[#586765]">
                      Images larger than 1 MB are compressed automatically and uploaded only when the final file is within the 1 MB limit.
                    </p>
                    <input
                      type="text"
                      value={form.companyLogoUrl || ''}
                      onChange={(e) => setForm({ ...form, companyLogoUrl: e.target.value })}
                      placeholder="Upload via editor or enter allowlisted /logos/... asset"
                      className="mt-2 w-full px-3 py-2 rounded-lg border border-[#E3ECEA] text-xs text-[#586765]"
                    />
                  </div>
                </fieldset>

                {/* Training details */}
                <fieldset className="space-y-3 pt-3 border-t border-[#F0F4F3]">
                  <legend className="text-xs font-bold uppercase tracking-wider text-[#176B68]">
                    Training Details
                  </legend>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#071B1C] mb-1">
                        Course Completed *
                      </label>
                      <select
                        required
                        value={form.courseId}
                        onChange={(e) => setForm({ ...form, courseId: e.target.value })}
                        className="w-full px-3 py-2 rounded-lg border border-[#E3ECEA] text-sm bg-white"
                      >
                        {courses.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.title}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#071B1C] mb-1">
                        Course Completion Date
                      </label>
                      <input
                        type="date"
                        value={form.courseCompletionDate || ''}
                        onChange={(e) =>
                          setForm({ ...form, courseCompletionDate: e.target.value })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-[#E3ECEA] text-sm"
                      />
                    </div>
                  </div>
                </fieldset>

                {/* Additional details */}
                <fieldset className="space-y-3 pt-3 border-t border-[#F0F4F3]">
                  <legend className="text-xs font-bold uppercase tracking-wider text-[#176B68]">
                    Additional Details
                  </legend>
                  <div>
                    <label className="block text-xs font-semibold text-[#071B1C] mb-1">
                      Candidate Testimonial (Optional, max 600 chars)
                    </label>
                    <textarea
                      rows={3}
                      maxLength={600}
                      value={form.testimonial || ''}
                      onChange={(e) => setForm({ ...form, testimonial: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-[#E3ECEA] text-sm"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-[#071B1C] mb-1">
                        LinkedIn Profile URL
                      </label>
                      <input
                        type="url"
                        value={form.linkedinUrl || ''}
                        onChange={(e) => setForm({ ...form, linkedinUrl: e.target.value })}
                        placeholder="https://www.linkedin.com/in/..."
                        className="w-full px-3 py-2 rounded-lg border border-[#E3ECEA] text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#071B1C] mb-1">
                        Display Order
                      </label>
                      <input
                        type="number"
                        value={form.displayOrder ?? 0}
                        onChange={(e) =>
                          setForm({ ...form, displayOrder: Number(e.target.value) })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-[#E3ECEA] text-sm"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#071B1C]">
                      <input
                        type="checkbox"
                        checked={Boolean(form.isFeatured)}
                        onChange={(e) => setForm({ ...form, isFeatured: e.target.checked })}
                      />
                      Featured placement
                    </label>

                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-[#071B1C]">Status:</span>
                      <select
                        value={form.status}
                        onChange={(e) =>
                          setForm({ ...form, status: e.target.value as 'draft' | 'published' })
                        }
                        className="px-3 py-1.5 rounded-lg border border-[#E3ECEA] text-xs font-semibold bg-white"
                      >
                        <option value="draft">Draft</option>
                        <option value="published" disabled={!form.consentConfirmed}>
                          Published
                        </option>
                      </select>
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#E3ECEA] bg-[#F8FAFA] p-3">
                    <label className="flex items-start gap-2.5 text-xs text-[#071B1C] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(form.consentConfirmed)}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setForm((prev) => ({
                            ...prev,
                            consentConfirmed: checked,
                            status: !checked && prev.status === 'published' ? 'draft' : prev.status,
                          }));
                        }}
                        className="mt-0.5"
                      />
                      <span>
                        <span className="font-semibold block">
                          Candidate publication consent confirmed
                        </span>
                        <span className="text-[#586765]">
                          Required before publishing. Confirms the graduate authorized YSM Infotech to publish their name, photograph, company, role, and testimonial.
                        </span>
                      </span>
                    </label>
                  </div>
                </fieldset>

                <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#E3ECEA]">
                  <button
                    type="button"
                    onClick={closeFormModal}
                    className="px-4 py-2 rounded-xl border border-[#E3ECEA] text-sm font-semibold text-[#586765] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving || uploadingKind !== null}
                    className="px-5 py-2 rounded-xl bg-[#102B46] text-white text-sm font-semibold hover:bg-[#176B68] disabled:opacity-60 cursor-pointer"
                  >
                    {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Save Profile'}
                  </button>
                </div>
              </form>

              {/* Dual Live Placement Preview (Homepage Slider & Card) */}
              <div className="lg:col-span-5">
                <div className="sticky top-4 bg-[#FAF8F4] border border-[#E3ECEA] rounded-2xl p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-[#586765]">
                      Live Preview
                    </span>
                    <div className="inline-flex rounded-lg border border-[#E3ECEA] bg-white p-0.5 text-xs">
                      <button
                        type="button"
                        onClick={() => setPreviewMode('slider')}
                        className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                          previewMode === 'slider'
                            ? 'bg-[#102B46] text-white'
                            : 'text-[#586765]'
                        }`}
                      >
                        Homepage Slider
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewMode('card')}
                        className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                          previewMode === 'card'
                            ? 'bg-[#102B46] text-white'
                            : 'text-[#586765]'
                        }`}
                      >
                        Card View
                      </button>
                    </div>
                  </div>

                  {previewMode === 'slider' ? (
                    <div>
                      <div className="relative w-full max-w-[360px] mx-auto aspect-[4/5] rounded-[10px] overflow-hidden border border-[#E3ECEA] bg-white">
                        {form.candidateImageUrl ? (
                          <PlacementCandidatePhoto
                            src={form.candidateImageUrl}
                            alt={form.candidateName || 'Candidate preview'}
                            candidateName={form.candidateName || 'Candidate Preview'}
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-xs text-[#586765]">
                            Upload candidate photograph to preview
                          </div>
                        )}
                      </div>
                      <div className="mt-3 flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h4 className="text-base font-bold text-[#071B1C] truncate">
                            {form.candidateName || 'Candidate Full Name'}
                          </h4>
                          <p className="text-xs font-semibold text-[#176B68]">
                            {form.jobTitle || 'Job Designation'}
                          </p>
                          <p className="text-[11px] text-[#586765] mt-0.5">
                            {selectedCourseTitle} &middot; Class of {derivedYear}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {form.companyLogoUrl && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={form.companyLogoUrl}
                              alt={form.companyName || 'Company logo'}
                              className="w-5 h-5 object-contain rounded border border-[#E3ECEA] bg-white p-0.5"
                            />
                          )}
                          <span className="text-xs font-medium text-[#102B46]">
                            {form.companyName || 'Company Name'}
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="max-w-xs mx-auto">
                      <PlacementCard
                        profile={{
                          id: editingId || 'preview',
                          candidateName: form.candidateName || 'Candidate Full Name',
                          candidateImageUrl: form.candidateImageUrl || '',
                          candidateLocation: form.candidateLocation || null,
                          companyName: form.companyName || 'Company Name',
                          companyLogoUrl: form.companyLogoUrl || null,
                          jobTitle: form.jobTitle || 'Job Designation',
                          employmentType: form.employmentType || null,
                          courseId: form.courseId,
                          courseTitle: selectedCourseTitle,
                          placementDate: form.placementDate || '',
                          placementYear: derivedYear,
                          testimonial: form.testimonial || null,
                          linkedinUrl: form.linkedinUrl || null,
                          isFeatured: Boolean(form.isFeatured),
                        }}
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Image Editor Modal */}
      {editorState?.open && (
        <PlacementImageEditorModal
          open={editorState.open}
          kind={editorState.kind}
          sourceUrl={editorState.sourceUrl}
          originalFileSize={editorState.originalFileSize}
          onCancel={handleEditorCancel}
          onApply={handleEditorApply}
        />
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#E3ECEA] max-w-md w-full p-6 space-y-4">
            <h3 className="text-lg font-bold text-[#071B1C]">Delete Placement Profile?</h3>
            <p className="text-sm text-[#586765]">
              Are you sure you want to delete the placement profile for{' '}
              <span className="font-semibold text-[#071B1C]">{deleteTarget.candidateName}</span> at{' '}
              <span className="font-semibold text-[#071B1C]">{deleteTarget.companyName}</span>? This
              action cannot be undone.
            </p>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl border border-[#E3ECEA] text-sm font-semibold text-[#586765] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl bg-red-600 text-white text-sm font-semibold hover:bg-red-700 cursor-pointer"
              >
                Delete Profile
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
