'use client';

import React, { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type {
  EngagementKpiSummary,
  StudentEngagementRow,
} from '@/lib/admin/engagement-queries';
import type { EngagementSegment, EngagementThresholds } from '@/lib/admin/engagement-engine';
import type { EngagementCampaignKey } from '@/lib/email/templates';
import {
  previewEngagementEmailAction,
  sendEngagementCampaignAction,
  upsertStudentFollowUpAction,
} from '@/app/actions/admin-engagement';

interface Props {
  data: {
    kpis: EngagementKpiSummary;
    rows: StudentEngagementRow[];
    totalFiltered: number;
    page: number;
    pageSize: number;
    totalPages: number;
    courses: Array<{ id: string; title: string }>;
    thresholds: EngagementThresholds;
    followUpMigrationPending: boolean;
  };
  initialFilters: {
    search: string;
    activityPeriod: string;
    courseId: string;
    segment: string;
    completionStatus: string;
    expiryFilter: string;
    followUpStatus: string;
    progressRange: string;
    sort: string;
  };
}

const SEGMENT_LABELS: Record<EngagementSegment, { label: string; cls: string }> = {
  active: { label: 'Active', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  at_risk: { label: 'At Risk', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  inactive: { label: 'Inactive', cls: 'bg-orange-50 text-orange-800 border-orange-200' },
  dormant: { label: 'Dormant', cls: 'bg-rose-50 text-rose-800 border-rose-200' },
  unavailable: {
    label: 'Activity data unavailable',
    cls: 'bg-slate-50 text-slate-700 border-slate-200',
  },
};

const CAMPAIGN_OPTIONS: Array<{ key: EngagementCampaignKey; label: string }> = [
  { key: 'welcome_start', label: '1. Welcome & Learning-Start Reminder' },
  { key: 'inactivity_7d', label: '2. 7-Day Inactivity Reminder' },
  { key: 'inactivity_14d', label: '3. 14-Day Inactivity Follow-up' },
  { key: 'completion_encouragement', label: '4. Course Completion Encouragement' },
  { key: 'expiry_reminder', label: '5. Upcoming Enrollment Expiry Reminder' },
];

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function StudentEngagementClient({ data, initialFilters }: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [filters, setFilters] = useState(initialFilters);
  const [activeDays, setActiveDays] = useState(String(data.thresholds.activeDays));
  const [atRiskDays, setAtRiskDays] = useState(String(data.thresholds.atRiskDays));
  const [inactiveDays, setInactiveDays] = useState(String(data.thresholds.inactiveDays));
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Follow-up modal state
  const [followUpStudent, setFollowUpStudent] = useState<StudentEngagementRow | null>(null);
  const [fuStatus, setFuStatus] = useState<'pending' | 'contacted' | 'resolved'>('pending');
  const [fuDate, setFuDate] = useState('');
  const [fuNote, setFuNote] = useState('');

  // Targeted email modal state
  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const [campaignKey, setCampaignKey] = useState<EngagementCampaignKey>('inactivity_7d');
  const [cooldownHours, setCooldownHours] = useState('72');
  const [previewData, setPreviewData] = useState<{
    subject: string;
    html: string;
    text: string;
    recipientEmail: string;
  } | null>(null);
  const [confirmSendStep, setConfirmSendStep] = useState(false);

  const pushQuery = (nextFilters: typeof filters, nextPage = 1) => {
    const qs = new URLSearchParams();
    Object.entries(nextFilters).forEach(([k, v]) => {
      if (v && v !== 'all' && !(k === 'sort' && v === 'risk_desc')) {
        qs.set(k, v);
      }
    });
    if (activeDays !== '7') qs.set('activeDays', activeDays);
    if (atRiskDays !== '14') qs.set('atRiskDays', atRiskDays);
    if (inactiveDays !== '30') qs.set('inactiveDays', inactiveDays);
    if (nextPage > 1) qs.set('page', String(nextPage));
    const qStr = qs.toString();
    router.push(qStr ? `/admin/student-engagement?${qStr}` : '/admin/student-engagement');
  };

  const handleApplyFilters = (e: React.FormEvent) => {
    e.preventDefault();
    pushQuery(filters, 1);
  };

  const handleClearFilters = () => {
    const reset = {
      search: '',
      activityPeriod: 'all',
      courseId: 'all',
      segment: 'all',
      completionStatus: 'all',
      expiryFilter: 'all',
      followUpStatus: 'all',
      progressRange: 'all',
      sort: 'risk_desc',
    };
    setFilters(reset);
    setActiveDays('7');
    setAtRiskDays('14');
    setInactiveDays('30');
    router.push('/admin/student-engagement');
  };

  const handleExportCsv = () => {
    const headers = [
      'Student ID',
      'Name',
      'Email',
      'Phone',
      'Segment',
      'Active Enrollments',
      'Avg Progress (%)',
      'Completed Lessons',
      'Remaining Lessons',
      'Last Recorded Activity',
      'Days Since Activity',
      'Soonest Expiry',
      'Follow-up Status',
      'Risk Reasons',
    ];
    const csvRows = [
      headers.map(escapeCsvCell).join(','),
      ...data.rows.map((r) =>
        [
          r.id,
          r.name,
          r.email,
          r.phone || '',
          SEGMENT_LABELS[r.segment].label,
          r.activeEnrollments,
          r.avgProgress,
          r.completedLessons,
          r.remainingLessons,
          r.lastActivityAt || 'Activity data unavailable',
          r.daysSinceActivity ?? 'N/A',
          r.soonestExpiryAt || 'No expiry',
          r.followUpStatus,
          r.risks.map((x) => x.explanation).join(' | '),
        ]
          .map(escapeCsvCell)
          .join(',')
      ),
    ];
    const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ysm-student-engagement-page-${data.page}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === data.rows.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(data.rows.map((r) => r.id));
    }
  };

  const toggleSelectRow = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const openFollowUpModal = (row: StudentEngagementRow) => {
    setFollowUpStudent(row);
    setFuStatus(row.followUpStatus === 'none' ? 'pending' : row.followUpStatus);
    setFuDate(row.followUpDate ? row.followUpDate.slice(0, 10) : '');
    setFuNote(row.followUpNote || '');
  };

  const handleSaveFollowUp = (e: React.FormEvent) => {
    e.preventDefault();
    if (!followUpStudent) return;
    startTransition(async () => {
      setFeedback(null);
      const res = await upsertStudentFollowUpAction({
        studentId: followUpStudent.id,
        status: fuStatus,
        followUpDate: fuDate || null,
        note: fuNote,
        riskReasons: followUpStudent.risks.map((r) => r.explanation),
      });
      if (res.success) {
        setFeedback({ type: 'ok', text: `Follow-up updated for ${followUpStudent.name}.` });
        setFollowUpStudent(null);
        router.refresh();
      } else {
        setFeedback({ type: 'err', text: res.error || 'Could not save follow-up.' });
      }
    });
  };

  const handlePreviewEmail = () => {
    const sampleId = selectedIds[0] || data.rows[0]?.id;
    if (!sampleId) return;
    startTransition(async () => {
      setFeedback(null);
      const res = await previewEngagementEmailAction({
        campaignKey,
        studentId: sampleId,
      });
      if (res.success && res.subject && res.html && res.text && res.recipientEmail) {
        setPreviewData({
          subject: res.subject,
          html: res.html,
          text: res.text,
          recipientEmail: res.recipientEmail,
        });
      } else {
        setFeedback({ type: 'err', text: res.error || 'Could not generate preview.' });
      }
    });
  };

  const handleSendCampaign = () => {
    if (selectedIds.length === 0) return;
    startTransition(async () => {
      setFeedback(null);
      const res = await sendEngagementCampaignAction({
        campaignKey,
        studentIds: selectedIds,
        cooldownHours: Number(cooldownHours || 72),
      });
      setEmailModalOpen(false);
      setConfirmSendStep(false);
      setPreviewData(null);
      setSelectedIds([]);
      setFeedback({
        type: res.failedCount === 0 ? 'ok' : 'err',
        text: `Campaign completed: ${res.sentCount} accepted by Gmail SMTP, ${res.skippedCooldownCount} skipped (cooldown), ${res.failedCount} failed. Note: SMTP acceptance does not guarantee inbox delivery.`,
      });
      router.refresh();
    });
  };

  const kpiCards = [
    { label: 'Active Learners', value: data.kpis.totalActiveLearners, hint: 'Active account & enrollment' },
    { label: 'Active (<= 7d)', value: data.kpis.activeLast7Days, hint: 'Recorded activity in 7 days' },
    { label: 'Inactive (8-14d)', value: data.kpis.inactive7Days, hint: 'No activity for 8-14 days' },
    { label: 'Inactive (15-30d)', value: data.kpis.inactive14Days, hint: 'No activity for 15-30 days' },
    { label: 'Dormant (> 30d)', value: data.kpis.inactive30PlusDays, hint: 'No activity > 30 days' },
    { label: 'Incomplete Courses', value: data.kpis.withIncompleteCourses, hint: 'Active incomplete enrollments' },
    { label: 'Zero Progress', value: data.kpis.zeroProgressStudents, hint: 'Enrolled with 0% progress' },
    { label: 'Completed Students', value: data.kpis.completedStudents, hint: '>= 1 completed course' },
    {
      label: 'Completion Rate',
      value: `${data.kpis.courseCompletionRate}%`,
      hint: `${data.kpis.completedEnrollments}/${data.kpis.totalEnrollments} enrollments`,
    },
  ];

  return (
    <div className="p-6 sm:p-8 lg:p-10 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#E3ECEA]">
        <div>
          <p className="text-[11px] font-mono font-semibold uppercase tracking-widest text-[#176B68]">
            Academic Intelligence &bull; Retention Operations
          </p>
          <h1 className="text-2xl font-bold text-[#111817] mt-1">
            Student Engagement & Retention
          </h1>
          <p className="text-xs text-[#586765] mt-1">
            Activity classification uses recorded lesson/course timestamps only (never registration dates).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3.5 py-2 rounded-lg border border-[#E3ECEA] bg-white text-xs font-semibold text-[#111817] hover:bg-[#F5F9F8] cursor-pointer"
          >
            Export CSV
          </button>
          <button
            type="button"
            disabled={selectedIds.length === 0}
            onClick={() => {
              setConfirmSendStep(false);
              setPreviewData(null);
              setEmailModalOpen(true);
            }}
            className="px-4 py-2 rounded-lg bg-[#176B68] text-white text-xs font-bold hover:bg-[#102E2D] disabled:opacity-45 cursor-pointer"
          >
            Send Targeted Email ({selectedIds.length})
          </button>
        </div>
      </div>

      {data.followUpMigrationPending && (
        <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs text-amber-900">
          <strong>Pending Migration Approval:</strong> Apply{' '}
          <code className="font-mono break-all">supabase/migrations/20261224000002_student_engagement_followups.sql</code>{' '}
          after owner approval to persist follow-up statuses and dedicated notification logs. Engagement analytics and audit-logged email sends remain operational.
        </div>
      )}

      {feedback && (
        <div
          className={`rounded-xl px-4 py-3 text-xs font-medium border ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* 9 Real KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {kpiCards.map((k) => (
          <div key={k.label} className="rounded-xl bg-white border border-[#E3ECEA] p-4">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#586765]">
              {k.label}
            </div>
            <div className="text-2xl font-bold text-[#111817] mt-1">{k.value}</div>
            <div className="text-[11px] text-[#586765] mt-1">{k.hint}</div>
          </div>
        ))}
      </div>

      {/* Filters & Configurable Thresholds */}
      <form
        onSubmit={handleApplyFilters}
        className="rounded-2xl bg-white border border-[#E3ECEA] p-4 space-y-3"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <input
            type="text"
            value={filters.search}
            onChange={(e) => setFilters({ ...filters, search: e.target.value })}
            placeholder="Search name, email, phone..."
            className="px-3 py-2 rounded-lg border border-[#E3ECEA]"
          />
          <select
            value={filters.segment}
            onChange={(e) => setFilters({ ...filters, segment: e.target.value })}
            className="px-3 py-2 rounded-lg border border-[#E3ECEA]"
          >
            <option value="all">All Segments</option>
            <option value="active">Active (&le; {activeDays}d)</option>
            <option value="at_risk">At Risk ({Number(activeDays) + 1}–{atRiskDays}d)</option>
            <option value="inactive">Inactive ({Number(atRiskDays) + 1}–{inactiveDays}d)</option>
            <option value="dormant">Dormant (&gt; {inactiveDays}d)</option>
            <option value="unavailable">Activity Data Unavailable</option>
          </select>
          <select
            value={filters.courseId}
            onChange={(e) => setFilters({ ...filters, courseId: e.target.value })}
            className="px-3 py-2 rounded-lg border border-[#E3ECEA]"
          >
            <option value="all">All Courses</option>
            {data.courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
          <select
            value={filters.activityPeriod}
            onChange={(e) => setFilters({ ...filters, activityPeriod: e.target.value })}
            className="px-3 py-2 rounded-lg border border-[#E3ECEA]"
          >
            <option value="all">All Activity Periods</option>
            <option value="7d">Active in last 7 days</option>
            <option value="14d">Inactive 8–14 days</option>
            <option value="30d">Inactive 15–30 days</option>
            <option value="30d_plus">Dormant &gt; 30 days</option>
            <option value="unavailable">Activity data unavailable</option>
          </select>

          <select
            value={filters.completionStatus}
            onChange={(e) => setFilters({ ...filters, completionStatus: e.target.value })}
            className="px-3 py-2 rounded-lg border border-[#E3ECEA]"
          >
            <option value="all">All Completion Statuses</option>
            <option value="not_started">Not Started (0%)</option>
            <option value="in_progress">In Progress (1–74%)</option>
            <option value="close_to_completion">Close to Completion (75–99%)</option>
            <option value="completed">Completed (100%)</option>
          </select>
          <select
            value={filters.expiryFilter}
            onChange={(e) => setFilters({ ...filters, expiryFilter: e.target.value })}
            className="px-3 py-2 rounded-lg border border-[#E3ECEA]"
          >
            <option value="all">All Expiry Windows</option>
            <option value="expiring_soon">Expiring within 14 days</option>
            <option value="expired">Expired</option>
            <option value="no_expiry">No Expiry Set</option>
          </select>
          <select
            value={filters.followUpStatus}
            onChange={(e) => setFilters({ ...filters, followUpStatus: e.target.value })}
            className="px-3 py-2 rounded-lg border border-[#E3ECEA]"
          >
            <option value="all">All Follow-up Statuses</option>
            <option value="pending">Pending</option>
            <option value="contacted">Contacted</option>
            <option value="resolved">Resolved</option>
            <option value="none">No Follow-up</option>
          </select>
          <select
            value={filters.progressRange}
            onChange={(e) => setFilters({ ...filters, progressRange: e.target.value })}
            className="px-3 py-2 rounded-lg border border-[#E3ECEA]"
          >
            <option value="all">All Progress Ranges</option>
            <option value="0">0%</option>
            <option value="1_25">1% – 25%</option>
            <option value="26_74">26% – 74%</option>
            <option value="75_99">75% – 99%</option>
            <option value="100">100%</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E3ECEA] text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-semibold text-[#586765]">Thresholds (days):</span>
            <label className="flex items-center gap-1">
              Active &le;
              <input
                type="number"
                min={1}
                max={30}
                value={activeDays}
                onChange={(e) => setActiveDays(e.target.value)}
                className="w-14 px-2 py-1 rounded border border-[#E3ECEA]"
              />
            </label>
            <label className="flex items-center gap-1">
              At-Risk &le;
              <input
                type="number"
                min={2}
                max={60}
                value={atRiskDays}
                onChange={(e) => setAtRiskDays(e.target.value)}
                className="w-14 px-2 py-1 rounded border border-[#E3ECEA]"
              />
            </label>
            <label className="flex items-center gap-1">
              Inactive &le;
              <input
                type="number"
                min={3}
                max={180}
                value={inactiveDays}
                onChange={(e) => setInactiveDays(e.target.value)}
                className="w-14 px-2 py-1 rounded border border-[#E3ECEA]"
              />
            </label>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={filters.sort}
              onChange={(e) => setFilters({ ...filters, sort: e.target.value })}
              className="px-3 py-1.5 rounded-lg border border-[#E3ECEA]"
            >
              <option value="risk_desc">Sort: Highest Risk First</option>
              <option value="last_activity_asc">Sort: Oldest Activity</option>
              <option value="progress_asc">Sort: Lowest Progress</option>
              <option value="progress_desc">Sort: Highest Progress</option>
              <option value="name_asc">Sort: Name (A–Z)</option>
            </select>
            <button
              type="submit"
              className="px-4 py-1.5 rounded-lg bg-[#176B68] text-white font-bold cursor-pointer"
            >
              Apply
            </button>
            <button
              type="button"
              onClick={handleClearFilters}
              className="px-3 py-1.5 rounded-lg border border-[#E3ECEA] font-semibold text-[#586765] cursor-pointer"
            >
              Clear
            </button>
          </div>
        </div>
      </form>

      {/* Engagement Table */}
      <div className="rounded-2xl bg-white border border-[#E3ECEA] overflow-x-auto">
        <table className="w-full text-left text-xs min-w-[960px]">
          <thead className="bg-[#F8FAFA] border-b border-[#E3ECEA] text-[11px] uppercase tracking-wider text-[#586765]">
            <tr>
              <th className="p-3.5 w-10">
                <input
                  type="checkbox"
                  checked={data.rows.length > 0 && selectedIds.length === data.rows.length}
                  onChange={toggleSelectAll}
                  aria-label="Select all students on page"
                />
              </th>
              <th className="p-3.5">Learner</th>
              <th className="p-3.5">Segment & Activity</th>
              <th className="p-3.5">Progress & Lessons</th>
              <th className="p-3.5">Explainable Risk Indicators</th>
              <th className="p-3.5">Follow-up</th>
              <th className="p-3.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E3ECEA]">
            {data.rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="p-8 text-center text-[#586765]">
                  No students match the selected engagement filters.
                </td>
              </tr>
            ) : (
              data.rows.map((row) => {
                const seg = SEGMENT_LABELS[row.segment];
                return (
                  <tr key={row.id} className="hover:bg-[#F8FAFA]">
                    <td className="p-3.5 align-top">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(row.id)}
                        onChange={() => toggleSelectRow(row.id)}
                        aria-label={`Select ${row.name}`}
                      />
                    </td>
                    <td className="p-3.5 align-top">
                      <div className="font-bold text-[#111817]">{row.name}</div>
                      <div className="text-[#586765]">{row.email}</div>
                      <div className="text-[11px] text-[#586765] mt-1">
                        {row.courses.length} course(s) &bull; {row.activeEnrollments} active
                      </div>
                    </td>
                    <td className="p-3.5 align-top space-y-1">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold border ${seg.cls}`}
                      >
                        {seg.label}
                      </span>
                      <div className="text-[11px] text-[#586765]">
                        {row.lastActivityAt
                          ? `Last active: ${new Date(row.lastActivityAt).toLocaleDateString('en-IN')} (${row.daysSinceActivity}d ago)`
                          : 'Activity data unavailable'}
                      </div>
                      {row.soonestExpiryAt && (
                        <div className="text-[11px] text-[#586765]">
                          Expiry: {new Date(row.soonestExpiryAt).toLocaleDateString('en-IN')}
                        </div>
                      )}
                    </td>
                    <td className="p-3.5 align-top">
                      <div className="font-bold text-[#111817]">{row.avgProgress}% avg</div>
                      <div className="text-[11px] text-[#586765]">
                        {row.completedLessons} done &bull; {row.remainingLessons} remaining
                      </div>
                    </td>
                    <td className="p-3.5 align-top max-w-xs">
                      {row.risks.length === 0 ? (
                        <span className="text-[11px] text-emerald-700 font-medium">
                          No risk flags triggered
                        </span>
                      ) : (
                        <ul className="space-y-1">
                          {row.risks.map((risk) => (
                            <li
                              key={risk.code}
                              className={`text-[11px] px-2 py-1 rounded border ${
                                risk.severity === 'high'
                                  ? 'bg-rose-50 border-rose-200 text-rose-800'
                                  : 'bg-amber-50 border-amber-200 text-amber-800'
                              }`}
                            >
                              {risk.explanation}
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                    <td className="p-3.5 align-top">
                      <span className="inline-block px-2 py-0.5 rounded bg-[#F5F9F8] border border-[#E3ECEA] text-[11px] font-semibold capitalize">
                        {row.followUpStatus}
                      </span>
                      {row.followUpDate && (
                        <div className="text-[11px] text-[#586765] mt-1">
                          Due: {new Date(row.followUpDate).toLocaleDateString('en-IN')}
                        </div>
                      )}
                    </td>
                    <td className="p-3.5 align-top text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openFollowUpModal(row)}
                        className="px-2.5 py-1.5 rounded-lg border border-[#E3ECEA] text-[11px] font-semibold hover:bg-[#F5F9F8] cursor-pointer"
                      >
                        Follow-up
                      </button>
                      <Link
                        href={`/admin/students/${row.id}`}
                        className="inline-block px-2.5 py-1.5 rounded-lg bg-[#102E2D] text-white text-[11px] font-semibold"
                      >
                        360°
                      </Link>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div className="flex items-center justify-between text-xs text-[#586765]">
        <span>
          Page {data.page} of {data.totalPages} ({data.totalFiltered} matching students)
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={data.page <= 1}
            onClick={() => pushQuery(filters, data.page - 1)}
            className="px-3 py-1.5 rounded-lg border border-[#E3ECEA] bg-white disabled:opacity-40 cursor-pointer"
          >
            Previous
          </button>
          <button
            type="button"
            disabled={data.page >= data.totalPages}
            onClick={() => pushQuery(filters, data.page + 1)}
            className="px-3 py-1.5 rounded-lg border border-[#E3ECEA] bg-white disabled:opacity-40 cursor-pointer"
          >
            Next
          </button>
        </div>
      </div>

      {/* Follow-up Modal */}
      {followUpStudent && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveFollowUp}
            className="bg-white rounded-2xl border border-[#E3ECEA] max-w-md w-full p-6 space-y-4 text-xs"
          >
            <h2 className="text-base font-bold text-[#111817]">
              Follow-up: {followUpStudent.name}
            </h2>
            <div className="space-y-1">
              <label className="font-semibold text-[#586765]">Status</label>
              <select
                value={fuStatus}
                onChange={(e) => setFuStatus(e.target.value as 'pending' | 'contacted' | 'resolved')}
                className="w-full px-3 py-2 rounded-lg border border-[#E3ECEA]"
              >
                <option value="pending">Pending</option>
                <option value="contacted">Contacted</option>
                <option value="resolved">Resolved</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="font-semibold text-[#586765]">Next Follow-up Date</label>
              <input
                type="date"
                value={fuDate}
                onChange={(e) => setFuDate(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E3ECEA]"
              />
            </div>
            <div className="space-y-1">
              <label className="font-semibold text-[#586765]">Follow-up Note</label>
              <textarea
                rows={3}
                maxLength={2000}
                value={fuNote}
                onChange={(e) => setFuNote(e.target.value)}
                placeholder="Outcome of outreach or next steps..."
                className="w-full p-3 rounded-lg border border-[#E3ECEA]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setFollowUpStudent(null)}
                className="px-4 py-2 rounded-lg border border-[#E3ECEA] font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isPending}
                className="px-4 py-2 rounded-lg bg-[#176B68] text-white font-bold cursor-pointer disabled:opacity-50"
              >
                Save Follow-up
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Targeted Email Modal */}
      {emailModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#E3ECEA] max-w-2xl w-full p-6 space-y-4 text-xs max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-[#111817]">
                Targeted Gmail Notification ({selectedIds.length} selected)
              </h2>
              <button
                type="button"
                onClick={() => setEmailModalOpen(false)}
                className="text-[#586765] font-semibold cursor-pointer"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2 space-y-1">
                <label className="font-semibold text-[#586765]">Email Campaign Template</label>
                <select
                  value={campaignKey}
                  onChange={(e) => {
                    setCampaignKey(e.target.value as EngagementCampaignKey);
                    setPreviewData(null);
                    setConfirmSendStep(false);
                  }}
                  className="w-full px-3 py-2 rounded-lg border border-[#E3ECEA]"
                >
                  {CAMPAIGN_OPTIONS.map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="font-semibold text-[#586765]">Duplicate Cooldown (hours)</label>
                <input
                  type="number"
                  min={1}
                  max={720}
                  value={cooldownHours}
                  onChange={(e) => setCooldownHours(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#E3ECEA]"
                />
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handlePreviewEmail}
                disabled={isPending}
                className="px-4 py-2 rounded-lg border border-[#176B68] text-[#176B68] font-bold cursor-pointer"
              >
                Preview Email
              </button>
              {!confirmSendStep ? (
                <button
                  type="button"
                  onClick={() => setConfirmSendStep(true)}
                  className="px-4 py-2 rounded-lg bg-[#176B68] text-white font-bold cursor-pointer"
                >
                  Prepare Send ({selectedIds.length})
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isPending}
                  onClick={handleSendCampaign}
                  className="px-4 py-2 rounded-lg bg-rose-700 text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  Confirm & Send via Gmail SMTP
                </button>
              )}
            </div>

            {previewData && (
              <div className="rounded-xl border border-[#E3ECEA] bg-[#F8FAFA] p-4 space-y-2">
                <div className="font-semibold text-[#111817]">
                  Preview Recipient: {previewData.recipientEmail}
                </div>
                <div className="font-semibold text-[#176B68]">
                  Subject: {previewData.subject}
                </div>
                <iframe
                  title="Email preview"
                  sandbox=""
                  srcDoc={previewData.html}
                  className="w-full h-72 rounded-lg border border-[#E3ECEA] bg-white"
                />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
