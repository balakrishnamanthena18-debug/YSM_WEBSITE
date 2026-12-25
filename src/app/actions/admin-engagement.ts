'use server';

import crypto from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { getSession } from '@/lib/auth/session';
import { getPool } from '@/lib/db/postgres';
import { logAuditAction } from '@/lib/db';
import { getAppBaseUrl, sendTransactionalEmail } from '@/lib/email/mailer';
import {
  EngagementCampaignKey,
  buildEngagementCampaignTemplate,
} from '@/lib/email/templates';
import { evaluateStudentEngagement } from '@/lib/admin/engagement-engine';
import {
  finalizeEngagementSend,
  tryClaimEngagementSend,
} from '@/lib/admin/engagement-claims';

async function requireAdmin() {
  const session = await getSession();
  if (!session || session.user.role !== 'admin') {
    throw new Error('FORBIDDEN: Administrator access required.');
  }
  return session.user;
}

const VALID_CAMPAIGNS: EngagementCampaignKey[] = [
  'welcome_start',
  'inactivity_7d',
  'inactivity_14d',
  'completion_encouragement',
  'expiry_reminder',
];

async function getStudentCampaignContext(studentId: string) {
  const pool = getPool();
  if (!pool) throw new Error('Database pool is not configured.');

  const res = await pool.query<{
    id: string;
    name: string;
    email: string;
    course_title: string | null;
    progress_percentage: number | null;
    expires_at: Date | null;
    last_activity_at: Date | null;
  }>(
    `SELECT
       u.id,
       u.name,
       u.email,
       c.title AS course_title,
       cp.progress_percentage,
       e.expires_at,
       GREATEST(MAX(lp.last_watched_at), cp.updated_at, e.last_accessed_at) AS last_activity_at
     FROM public.users u
     LEFT JOIN public.enrollments e ON e.student_id = u.id AND e.status = 'active'
     LEFT JOIN public.courses c ON c.id = e.course_id
     LEFT JOIN public.course_progress cp ON cp.student_id = u.id AND cp.course_id = e.course_id
     LEFT JOIN public.lesson_progress lp ON lp.student_id = u.id AND lp.course_id = e.course_id
     WHERE u.id = $1 AND u.role = 'student'
     GROUP BY u.id, u.name, u.email, c.title, cp.progress_percentage, e.expires_at, cp.updated_at, e.last_accessed_at
     ORDER BY e.expires_at ASC NULLS LAST, cp.progress_percentage ASC NULLS FIRST
     LIMIT 1`,
    [studentId]
  );

  return res.rows[0] || null;
}

export async function previewEngagementEmailAction(params: {
  campaignKey: EngagementCampaignKey;
  studentId: string;
}) {
  await requireAdmin();
  if (!VALID_CAMPAIGNS.includes(params.campaignKey)) {
    return { success: false, error: 'Invalid campaign template.' };
  }

  const ctx = await getStudentCampaignContext(params.studentId);
  if (!ctx) {
    return { success: false, error: 'Student record not found.' };
  }

  const baseUrl = getAppBaseUrl() || 'https://ysminfotech.com';
  const evaluation = evaluateStudentEngagement({
    lastActivityAt: ctx.last_activity_at ? new Date(ctx.last_activity_at) : null,
    earliestEnrolledAt: null,
    activeEnrollments: ctx.course_title ? 1 : 0,
    completedCourses: 0,
    avgProgress: Number(ctx.progress_percentage ?? 0),
    zeroProgressActiveCount: 0,
    incompleteActiveCount: ctx.course_title ? 1 : 0,
    soonestExpiryAt: ctx.expires_at ? new Date(ctx.expires_at) : null,
  });

  const tpl = buildEngagementCampaignTemplate({
    campaignKey: params.campaignKey,
    studentName: ctx.name,
    courseTitle: ctx.course_title || undefined,
    progressPercentage: Number(ctx.progress_percentage ?? 0),
    daysSinceActivity: evaluation.daysSinceActivity,
    expiryDateText: ctx.expires_at
      ? new Date(ctx.expires_at).toLocaleDateString('en-IN', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        })
      : null,
    learningUrl: `${baseUrl}/learning`,
  });

  return {
    success: true,
    studentName: ctx.name,
    recipientEmail: ctx.email,
    subject: tpl.subject,
    html: tpl.html,
    text: tpl.text,
  };
}

export async function sendEngagementCampaignAction(params: {
  campaignKey: EngagementCampaignKey;
  studentIds: string[];
  cooldownHours?: number;
}) {
  const admin = await requireAdmin();
  const pool = getPool();
  if (!pool) {
    return {
      success: false,
      sentCount: 0,
      skippedCooldownCount: 0,
      failedCount: 0,
      migrationPending: false,
      details: [{ studentId: '-', email: '-', status: 'failed' as const, reason: 'Database unavailable' }],
    };
  }

  if (!VALID_CAMPAIGNS.includes(params.campaignKey)) {
    return {
      success: false,
      sentCount: 0,
      skippedCooldownCount: 0,
      failedCount: 0,
      migrationPending: false,
      details: [{ studentId: '-', email: '-', status: 'failed' as const, reason: 'Invalid campaign key' }],
    };
  }

  const uniqueIds = Array.from(new Set(params.studentIds || [])).slice(0, 100);
  if (uniqueIds.length === 0) {
    return {
      success: false,
      sentCount: 0,
      skippedCooldownCount: 0,
      failedCount: 0,
      migrationPending: false,
      details: [{ studentId: '-', email: '-', status: 'failed' as const, reason: 'Select at least one student.' }],
    };
  }

  const cooldownHours = Math.min(720, Math.max(1, Number(params.cooldownHours ?? 72)));
  const cooldownSince = new Date(Date.now() - cooldownHours * 60 * 60 * 1000);

  let migrationPending = false;
  const baseUrl = getAppBaseUrl() || 'https://ysminfotech.com';
  let sentCount = 0;
  let skippedCooldownCount = 0;
  let failedCount = 0;
  const details: Array<{
    studentId: string;
    email: string;
    status: 'accepted' | 'skipped_cooldown' | 'failed';
    messageId?: string;
    reason?: string;
  }> = [];

  for (const sid of uniqueIds) {
    const ctx = await getStudentCampaignContext(sid);
    if (!ctx) {
      failedCount++;
      details.push({ studentId: sid, email: '-', status: 'failed', reason: 'Student not found' });
      continue;
    }

    const claim = await tryClaimEngagementSend({
      pool,
      studentId: sid,
      campaignKey: params.campaignKey,
      cooldownHours,
    });

    if (!claim.claimed && !claim.migrationPending) {
      skippedCooldownCount++;
      details.push({
        studentId: sid,
        email: ctx.email,
        status: 'skipped_cooldown',
        reason:
          claim.reason === 'in_flight'
            ? 'Skipped: another send is currently in progress'
            : `Already sent within last ${cooldownHours}h cooldown window`,
      });
      continue;
    }

    if (!claim.claimed && claim.migrationPending) {
      migrationPending = true;
      const auditRes = await pool.query<{ entity_id: string }>(
        `SELECT entity_id
         FROM public.audit_logs
         WHERE entity_id = $1
           AND action = 'ENGAGEMENT_CAMPAIGN_EMAIL'
           AND metadata->>'campaignKey' = $2
           AND metadata->>'status' = 'accepted'
           AND timestamp >= $3
         LIMIT 1`,
        [sid, params.campaignKey, cooldownSince]
      );
      if (auditRes.rows.length > 0) {
        skippedCooldownCount++;
        details.push({
          studentId: sid,
          email: ctx.email,
          status: 'skipped_cooldown',
          reason: `Already sent within last ${cooldownHours}h cooldown window`,
        });
        continue;
      }
    }

    const evaluation = evaluateStudentEngagement({
      lastActivityAt: ctx.last_activity_at ? new Date(ctx.last_activity_at) : null,
      earliestEnrolledAt: null,
      activeEnrollments: ctx.course_title ? 1 : 0,
      completedCourses: 0,
      avgProgress: Number(ctx.progress_percentage ?? 0),
      zeroProgressActiveCount: 0,
      incompleteActiveCount: ctx.course_title ? 1 : 0,
      soonestExpiryAt: ctx.expires_at ? new Date(ctx.expires_at) : null,
    });

    const tpl = buildEngagementCampaignTemplate({
      campaignKey: params.campaignKey,
      studentName: ctx.name,
      courseTitle: ctx.course_title || undefined,
      progressPercentage: Number(ctx.progress_percentage ?? 0),
      daysSinceActivity: evaluation.daysSinceActivity,
      expiryDateText: ctx.expires_at
        ? new Date(ctx.expires_at).toLocaleDateString('en-IN', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
          })
        : null,
      learningUrl: `${baseUrl}/learning`,
    });

    let sendRes: Awaited<ReturnType<typeof sendTransactionalEmail>> = {
      sent: false,
      configured: true,
      errorCode: 'SMTP_SEND_FAILED',
    };
    try {
      sendRes = await sendTransactionalEmail({
        category: 'course_notification',
        toEmail: ctx.email,
        subject: tpl.subject,
        html: tpl.html,
        text: tpl.text,
      });
    } finally {
      if (claim.claimed) {
        await finalizeEngagementSend({
          pool,
          studentId: sid,
          campaignKey: params.campaignKey,
          claimToken: claim.claimToken,
          accepted: sendRes.sent,
        });
      }
    }

    const deliveryStatus = sendRes.sent ? 'accepted' : 'failed';
    if (sendRes.sent) {
      sentCount++;
      details.push({
        studentId: sid,
        email: ctx.email,
        status: 'accepted',
        messageId: sendRes.messageId,
      });
    } else {
      failedCount++;
      details.push({
        studentId: sid,
        email: ctx.email,
        status: 'failed',
        reason: sendRes.errorCode || 'SMTP delivery failed',
      });
    }

    if (!migrationPending) {
      try {
        await pool.query(
          `INSERT INTO public.engagement_notification_logs
             (id, student_id, campaign_key, recipient_email, subject, status, smtp_message_id, error_code, sent_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            `engn_${crypto.randomBytes(8).toString('hex')}`,
            sid,
            params.campaignKey,
            ctx.email,
            tpl.subject,
            deliveryStatus,
            sendRes.messageId || null,
            sendRes.errorCode || null,
            admin.id,
          ]
        );
      } catch (err: unknown) {
        const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
        if (code === '42P01') migrationPending = true;
        else throw err;
      }
    }

    logAuditAction(admin.id, 'ENGAGEMENT_CAMPAIGN_EMAIL', 'User', sid, {
      campaignKey: params.campaignKey,
      status: deliveryStatus,
      messageId: sendRes.messageId || null,
      errorCode: sendRes.errorCode || null,
    });
  }

  revalidatePath('/admin/student-engagement');
  return {
    success: failedCount === 0,
    sentCount,
    skippedCooldownCount,
    failedCount,
    migrationPending,
    details,
  };
}

export async function upsertStudentFollowUpAction(params: {
  studentId: string;
  status: 'pending' | 'contacted' | 'resolved';
  followUpDate?: string | null;
  note?: string;
  riskReasons?: string[];
}) {
  const admin = await requireAdmin();
  const pool = getPool();
  if (!pool) return { success: false, error: 'Database pool is not configured.' };

  if (!['pending', 'contacted', 'resolved'].includes(params.status)) {
    return { success: false, error: 'Invalid follow-up status.' };
  }

  const trimmedNote = (params.note || '').trim();
  if (trimmedNote.length > 2000) {
    return { success: false, error: 'Follow-up note must not exceed 2,000 characters.' };
  }

  const followUpIso = params.followUpDate ? new Date(params.followUpDate).toISOString() : null;
  const id = `fu_${crypto.randomBytes(8).toString('hex')}`;

  try {
    await pool.query(
      `INSERT INTO public.student_followups
         (id, student_id, status, risk_reasons, follow_up_date, assigned_admin_id, note, updated_by)
       VALUES ($1, $2, $3, $4::jsonb, $5::timestamptz, $6, $7, $6)
       ON CONFLICT (student_id) DO UPDATE SET
         status = EXCLUDED.status,
         risk_reasons = EXCLUDED.risk_reasons,
         follow_up_date = EXCLUDED.follow_up_date,
         assigned_admin_id = EXCLUDED.assigned_admin_id,
         note = EXCLUDED.note,
         updated_by = EXCLUDED.updated_by,
         updated_at = NOW()`,
      [
        id,
        params.studentId,
        params.status,
        JSON.stringify(params.riskReasons || []),
        followUpIso,
        admin.id,
        trimmedNote || null,
      ]
    );
  } catch (err: unknown) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
    if (code === '42P01') {
      return {
        success: false,
        error:
          'Pending migration: apply 20261224000002_student_engagement_followups.sql after owner approval.',
      };
    }
    throw err;
  }

  logAuditAction(admin.id, 'STUDENT_FOLLOWUP_UPDATED', 'User', params.studentId, {
    status: params.status,
    followUpDate: followUpIso,
  });

  revalidatePath('/admin/student-engagement');
  revalidatePath(`/admin/students/${params.studentId}`);
  return { success: true };
}
