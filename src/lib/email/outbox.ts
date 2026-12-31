import crypto from 'node:crypto';
import { query, withTransaction } from '@/lib/db/postgres';
import {
  invalidateStudentActivationToken,
  issueStudentActivationToken,
} from '@/lib/auth/student-activation';
import {
  getAppBaseUrl,
  sendTransactionalEmail,
  type EmailCategory,
  type SendMailResult,
} from './mailer';
import {
  buildELearningEnrollmentTemplate,
  buildEmailConfirmationTemplate,
  buildLiveTrainingEnrollmentTemplate,
  buildPaymentConfirmationTemplate,
  buildStudentInvitationTemplate,
} from './templates';

export type EmailOutboxStatus = 'pending' | 'processing' | 'sent' | 'failed';

export type EmailOutboxTemplateKey =
  | 'student_invitation'
  | 'student_email_confirmation'
  | 'elearning_enrollment'
  | 'live_training_enrollment'
  | 'payment_confirmation'
  | 'raw_non_sensitive';

export interface EmailOutboxPayload {
  userId?: string;
  recipientName?: string;
  courseId?: string;
  courseTitle?: string;
  enrollmentId?: string;
  batchCode?: string;
  batchTitle?: string;
  instructorName?: string;
  scheduleDescription?: string;
  orderId?: string;
  orderNumber?: string;
  amountInr?: number;
  courseTitles?: string[];
}

export interface EmailOutboxRow {
  id: string;
  event_key: string;
  category: EmailCategory;
  template_key: EmailOutboxTemplateKey;
  payload: EmailOutboxPayload | null;
  to_email: string;
  subject: string;
  body_html: string | null;
  body_text: string | null;
  status: EmailOutboxStatus;
  attempts: number;
  max_attempts: number;
  last_error: string | null;
  next_retry_at: Date | string;
  lease_owner: string | null;
  lease_expires_at: Date | string | null;
  sent_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface EnqueueEmailResult {
  enqueued: boolean;
  alreadyExists: boolean;
  id?: string;
  error?: string;
}

export interface OutboxBatchResult {
  claimed: number;
  sent: number;
  retried: number;
  failed: number;
}

export type OutboxSender = (params: {
  category: EmailCategory;
  toEmail: string;
  subject: string;
  html: string;
  text: string;
}) => Promise<SendMailResult>;

const PERMANENT_ERROR_CODES = new Set([
  'INVALID_RECIPIENT',
  'INVALID_SUBJECT',
  'INVALID_REPLY_TO',
  'LOGO_ASSET_MISSING',
  'APP_URL_MISSING',
  'INVALID_OUTBOX_PAYLOAD',
  'ACCOUNT_ALREADY_ACTIVE_OR_INELIGIBLE',
  'EAUTH',
  'EENVELOPE',
  'ENOTFOUND',
]);

export function classifySmtpError(errorCode?: string): 'permanent' | 'transient' {
  if (!errorCode) return 'transient';
  const normalized = errorCode.trim().toUpperCase();
  return PERMANENT_ERROR_CODES.has(normalized) ? 'permanent' : 'transient';
}

export function computeRetryDelayMs(attempts: number, jitterRatio = Math.random()): number {
  const safeAttempts = Math.max(1, attempts);
  const baseMs = Math.min(3_600_000, 30_000 * Math.pow(2, safeAttempts - 1));
  const clampedJitter = Math.max(0, Math.min(1, jitterRatio));
  const jitterMs = Math.round(baseMs * 0.25 * clampedJitter);
  return baseMs + jitterMs;
}

/**
 * Resolve authoritative application base URL.
 * Fail-closed in production when APP_URL / NEXT_PUBLIC_APP_URL / VERCEL_URL is missing or invalid.
 */
export function resolveAuthoritativeAppBaseUrl(): string | null {
  const configured = getAppBaseUrl();
  if (configured) return configured;
  if (process.env.NODE_ENV === 'production') {
    return null;
  }
  return 'http://localhost:3000';
}

export async function enqueueEmailOutboxEvent(params: {
  eventKey: string;
  category: EmailCategory;
  templateKey?: EmailOutboxTemplateKey;
  payload?: EmailOutboxPayload | null;
  toEmail: string;
  subject: string;
  bodyHtml?: string | null;
  bodyText?: string | null;
  maxAttempts?: number;
}): Promise<EnqueueEmailResult> {
  const cleanEmail = params.toEmail.trim().toLowerCase();
  const id = `outbox_${crypto.randomUUID()}`;
  const maxAttempts = Math.max(1, Math.min(10, params.maxAttempts ?? 5));
  const templateKey: EmailOutboxTemplateKey = params.templateKey ?? 'raw_non_sensitive';

  // Never persist rendered credential-bearing HTML/text for activation or confirmation emails
  const isCredentialTemplate =
    templateKey === 'student_invitation' || templateKey === 'student_email_confirmation';
  const storedHtml = isCredentialTemplate ? null : (params.bodyHtml ?? null);
  const storedText = isCredentialTemplate ? null : (params.bodyText ?? null);

  try {
    const rows = await query<{ id: string }>(
      `INSERT INTO public.email_outbox (
         id, event_key, category, template_key, payload, to_email, subject,
         body_html, body_text, status, attempts, max_attempts, next_retry_at, created_at, updated_at
       )
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, 'pending', 0, $10, NOW(), NOW(), NOW())
       ON CONFLICT (event_key) DO NOTHING
       RETURNING id;`,
      [
        id,
        params.eventKey,
        params.category,
        templateKey,
        params.payload ? JSON.stringify(params.payload) : null,
        cleanEmail,
        params.subject,
        storedHtml,
        storedText,
        maxAttempts,
      ]
    );

    if (rows.length === 0) {
      return { enqueued: false, alreadyExists: true };
    }
    return { enqueued: true, alreadyExists: false, id: rows[0].id };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'OUTBOX_ENQUEUE_FAILED';
    console.error('[EMAIL_OUTBOX] Enqueue failed:', msg);
    return { enqueued: false, alreadyExists: false, error: msg };
  }
}

export async function queueAndDispatchPaymentConfirmationEmail(params: {
  orderId: string;
  orderNumber: string;
  toEmail: string;
  recipientName: string;
  amountInr: number;
  courseTitles: string[];
  sender?: OutboxSender;
}): Promise<{ queued: boolean; alreadyExists: boolean; sent: boolean; error?: string }> {
  const eventKey = `pay_confirm_${params.orderId}`;
  const enq = await enqueueEmailOutboxEvent({
    eventKey,
    category: 'payment_confirmation',
    templateKey: 'payment_confirmation',
    toEmail: params.toEmail,
    subject: 'Your YSM Infotech Enrollment is Confirmed!',
    payload: {
      orderId: params.orderId,
      orderNumber: params.orderNumber,
      recipientName: params.recipientName,
      amountInr: params.amountInr,
      courseTitles: params.courseTitles,
    },
  });

  if (!enq.enqueued && !enq.alreadyExists) {
    console.error(
      JSON.stringify({
        event: 'PAYMENT_CONFIRMATION_OUTBOX_ENQUEUE_FAILED',
        orderId: params.orderId,
        error: (enq.error || 'UNKNOWN').slice(0, 120),
        timestamp: new Date().toISOString(),
      })
    );
    return { queued: false, alreadyExists: false, sent: false, error: enq.error };
  }

  let batch: OutboxBatchResult = { claimed: 0, sent: 0, retried: 0, failed: 0 };
  try {
    batch = await processEmailOutboxBatch(`pay_confirm_${params.orderId}`, 5, {
      sender: params.sender,
    });
  } catch (err) {
    console.error(
      JSON.stringify({
        event: 'PAYMENT_CONFIRMATION_OUTBOX_DISPATCH_ERROR',
        orderId: params.orderId,
        error: err instanceof Error ? err.message.slice(0, 120) : 'UNKNOWN',
        timestamp: new Date().toISOString(),
      })
    );
  }

  return {
    queued: enq.enqueued,
    alreadyExists: enq.alreadyExists,
    sent: batch.sent > 0,
  };
}

export async function hasActiveOrSentOutboxEvent(eventKeyPrefix: string): Promise<boolean> {
  const rows = await query<{ id: string }>(
    `SELECT id
     FROM public.email_outbox
     WHERE event_key LIKE $1
       AND status IN ('pending', 'processing', 'sent')
     LIMIT 1;`,
    [`${eventKeyPrefix}%`]
  );
  return rows.length > 0;
}

async function markOutboxSent(id: string, workerId: string): Promise<boolean> {
  const rows = await query<{ id: string }>(
    `UPDATE public.email_outbox
     SET status = 'sent',
         sent_at = NOW(),
         payload = NULL,
         body_html = NULL,
         body_text = NULL,
         last_error = NULL,
         lease_owner = NULL,
         lease_expires_at = NULL,
         updated_at = NOW()
     WHERE id = $1 AND lease_owner = $2 AND status = 'processing'
     RETURNING id;`,
    [id, workerId]
  );
  return rows.length > 0;
}

async function markOutboxFailed(
  id: string,
  workerId: string,
  attempts: number,
  errorCode: string
): Promise<boolean> {
  const rows = await query<{ id: string }>(
    `UPDATE public.email_outbox
     SET status = 'failed',
         attempts = $3,
         last_error = $4,
         payload = NULL,
         body_html = NULL,
         body_text = NULL,
         lease_owner = NULL,
         lease_expires_at = NULL,
         updated_at = NOW()
     WHERE id = $1 AND lease_owner = $2 AND status = 'processing'
     RETURNING id;`,
    [id, workerId, attempts, errorCode.slice(0, 120)]
  );
  return rows.length > 0;
}

async function markOutboxRetry(
  id: string,
  workerId: string,
  attempts: number,
  errorCode: string
): Promise<boolean> {
  const nextRetryAt = new Date(Date.now() + computeRetryDelayMs(attempts));
  const rows = await query<{ id: string }>(
    `UPDATE public.email_outbox
     SET status = 'pending',
         attempts = $3,
         last_error = $4,
         next_retry_at = $5,
         lease_owner = NULL,
         lease_expires_at = NULL,
         updated_at = NOW()
     WHERE id = $1 AND lease_owner = $2 AND status = 'processing'
     RETURNING id;`,
    [id, workerId, attempts, errorCode.slice(0, 120), nextRetryAt.toISOString()]
  );
  return rows.length > 0;
}

export async function processEmailOutboxBatch(
  workerId: string,
  limit = 10,
  options?: {
    sender?: OutboxSender;
    leaseSeconds?: number;
  }
): Promise<OutboxBatchResult> {
  const safeLimit = Math.max(1, Math.min(50, limit));
  const leaseSeconds = Math.max(1, Math.min(600, options?.leaseSeconds ?? 180));
  const sender = options?.sender ?? sendTransactionalEmail;

  const claimedRows = await withTransaction(async (client) => {
    const res = await client.query<EmailOutboxRow>(
      `WITH candidates AS (
         SELECT o.id
         FROM public.email_outbox o
         WHERE (o.status = 'pending' AND o.next_retry_at <= NOW())
            OR (o.status = 'processing' AND o.lease_expires_at IS NOT NULL AND o.lease_expires_at <= NOW())
         ORDER BY o.next_retry_at ASC, o.created_at ASC
         LIMIT $1
         FOR UPDATE OF o SKIP LOCKED
       )
       UPDATE public.email_outbox o
       SET status = 'processing',
           lease_owner = $2,
           lease_expires_at = NOW() + ($3 * INTERVAL '1 second'),
           updated_at = NOW()
       FROM candidates c
       WHERE o.id = c.id
       RETURNING o.*;`,
      [safeLimit, workerId, leaseSeconds]
    );
    return res.rows;
  });

  const summary: OutboxBatchResult = {
    claimed: claimedRows.length,
    sent: 0,
    retried: 0,
    failed: 0,
  };

  for (const row of claimedRows) {
    let mintedTokenId: string | null = null;
    let mintedUserId: string | null = null;

    try {
      let subject = row.subject;
      let html = row.body_html || '';
      let text = row.body_text || '';
      let recipientEmail = row.to_email;

      if (
        row.template_key === 'student_invitation' ||
        row.template_key === 'student_email_confirmation'
      ) {
        const userId = row.payload?.userId;
        if (!userId) {
          await markOutboxFailed(row.id, workerId, row.attempts + 1, 'INVALID_OUTBOX_PAYLOAD');
          summary.failed += 1;
          continue;
        }

        // Verify target student account still requires activation
        const userRows = await query<{
          id: string;
          email: string;
          name: string;
          role: string;
          is_active: boolean;
        }>(
          `SELECT id, email, name, role, is_active
           FROM public.users
           WHERE id = $1
           LIMIT 1;`,
          [userId]
        );
        const targetUser = userRows[0];
        if (!targetUser || targetUser.role !== 'student' || targetUser.is_active) {
          await markOutboxFailed(
            row.id,
            workerId,
            row.attempts + 1,
            'ACCOUNT_ALREADY_ACTIVE_OR_INELIGIBLE'
          );
          summary.failed += 1;
          continue;
        }

        const baseUrl = resolveAuthoritativeAppBaseUrl();
        if (!baseUrl) {
          await markOutboxFailed(row.id, workerId, row.attempts + 1, 'APP_URL_MISSING');
          summary.failed += 1;
          continue;
        }

        // Generate fresh cryptographically secure token at send time; store only SHA-256 hash
        const issued = await issueStudentActivationToken(targetUser.id);
        mintedTokenId = issued.tokenId;
        mintedUserId = targetUser.id;

        const recipientName = row.payload?.recipientName || targetUser.name;
        const actionUrl = `${baseUrl}/activate-account?token=${encodeURIComponent(issued.rawToken)}`;
        recipientEmail = targetUser.email;

        const tpl =
          row.template_key === 'student_invitation'
            ? buildStudentInvitationTemplate({
                recipientName,
                activationUrl: actionUrl,
                portalUrl: `${baseUrl}/login`,
                supportEmail: process.env.SMTP_USER || 'support@ysminfotech.com',
              })
            : buildEmailConfirmationTemplate({
                recipientName,
                confirmationUrl: actionUrl,
                portalUrl: `${baseUrl}/login`,
                supportEmail: process.env.SMTP_USER || 'support@ysminfotech.com',
              });

        subject = tpl.subject;
        html = tpl.html;
        text = tpl.text;
      } else if (row.template_key === 'elearning_enrollment') {
        const baseUrl = resolveAuthoritativeAppBaseUrl();
        if (!baseUrl) {
          await markOutboxFailed(row.id, workerId, row.attempts + 1, 'APP_URL_MISSING');
          summary.failed += 1;
          continue;
        }
        const tpl = buildELearningEnrollmentTemplate({
          recipientName: row.payload?.recipientName || 'Student',
          courseTitle: row.payload?.courseTitle || 'YSM Course',
          portalUrl: `${baseUrl}/learning/my-courses`,
        });
        subject = tpl.subject;
        html = tpl.html;
        text = tpl.text;
      } else if (row.template_key === 'live_training_enrollment') {
        const baseUrl = resolveAuthoritativeAppBaseUrl();
        if (!baseUrl) {
          await markOutboxFailed(row.id, workerId, row.attempts + 1, 'APP_URL_MISSING');
          summary.failed += 1;
          continue;
        }
        const tpl = buildLiveTrainingEnrollmentTemplate({
          recipientName: row.payload?.recipientName || 'Student',
          courseTitle: row.payload?.courseTitle || 'YSM Live Training',
          batchCode: row.payload?.batchCode || '',
          batchTitle: row.payload?.batchTitle || '',
          instructorName: row.payload?.instructorName,
          scheduleDescription: row.payload?.scheduleDescription,
          portalUrl: `${baseUrl}/learning/my-courses`,
        });
        subject = tpl.subject;
        html = tpl.html;
        text = tpl.text;
      } else if (row.template_key === 'payment_confirmation') {
        const baseUrl = resolveAuthoritativeAppBaseUrl();
        if (!baseUrl) {
          await markOutboxFailed(row.id, workerId, row.attempts + 1, 'APP_URL_MISSING');
          summary.failed += 1;
          continue;
        }
        const orderId = row.payload?.orderId;
        const receiptUrl = orderId
          ? `${baseUrl}/api/learning/orders/${encodeURIComponent(orderId)}/receipt`
          : `${baseUrl}/learning/orders`;
        const tpl = buildPaymentConfirmationTemplate({
          recipientName: row.payload?.recipientName || 'Learner',
          orderNumber: row.payload?.orderNumber || orderId || 'YSM-ORDER',
          amountInr: typeof row.payload?.amountInr === 'number' ? row.payload.amountInr : 0,
          courseTitles: Array.isArray(row.payload?.courseTitles) ? row.payload.courseTitles : [],
          portalUrl: `${baseUrl}/learning/my-courses`,
          receiptUrl,
        });
        subject = tpl.subject;
        html = tpl.html;
        text = tpl.text;
      }

      let result: SendMailResult;
      try {
        result = await sender({
          category: row.category,
          toEmail: recipientEmail,
          subject,
          html,
          text,
        });
      } catch (err) {
        result = {
          sent: false,
          configured: true,
          errorCode:
            typeof err === 'object' && err !== null && 'code' in err
              ? String((err as { code?: unknown }).code || 'SMTP_SEND_FAILED')
              : 'SMTP_SEND_FAILED',
        };
      }

      if (result.sent) {
        if (await markOutboxSent(row.id, workerId)) {
          summary.sent += 1;
        }
        continue;
      }

      // Immediately invalidate any newly minted token that was not delivered
      if (mintedTokenId && mintedUserId) {
        await invalidateStudentActivationToken(mintedTokenId, mintedUserId).catch(() => {});
      }

      const nextAttempts = row.attempts + 1;
      const errorCode = result.errorCode || 'SMTP_SEND_FAILED';
      const isPermanent = classifySmtpError(errorCode) === 'permanent';

      if (isPermanent || nextAttempts >= row.max_attempts) {
        if (await markOutboxFailed(row.id, workerId, nextAttempts, errorCode)) {
          summary.failed += 1;
        }
      } else {
        if (await markOutboxRetry(row.id, workerId, nextAttempts, errorCode)) {
          summary.retried += 1;
        }
      }
    } catch (err) {
      if (mintedTokenId && mintedUserId) {
        await invalidateStudentActivationToken(mintedTokenId, mintedUserId).catch(() => {});
      }
      const errorCode = err instanceof Error ? err.message : 'OUTBOX_WORKER_ERROR';
      const nextAttempts = row.attempts + 1;
      if (nextAttempts >= row.max_attempts) {
        if (await markOutboxFailed(row.id, workerId, nextAttempts, errorCode)) {
          summary.failed += 1;
        }
      } else {
        if (await markOutboxRetry(row.id, workerId, nextAttempts, errorCode)) {
          summary.retried += 1;
        }
      }
    }
  }

  return summary;
}
