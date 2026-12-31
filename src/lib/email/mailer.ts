import fs from 'node:fs';
import path from 'node:path';
import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import {
  YSM_EMAIL_LOGO_CID,
  buildAdminNotificationTemplate,
  buildCourseNotificationTemplate,
  buildEnrollmentConfirmationTemplate,
  buildPaymentConfirmationTemplate,
  buildPaymentFailureTemplate,
  buildPasswordResetTemplate,
  buildWebsiteEnquiryTemplate,
  buildWelcomeTemplate,
  buildOrderConfirmationTemplate,
  buildPaymentVerificationPendingTemplate,
  buildRefundInitiatedTemplate,
  buildRefundCompletedTemplate,
  buildSupportRequestReceivedTemplate,
  buildStudentInvitationTemplate,
  buildEmailConfirmationTemplate,
  buildELearningEnrollmentTemplate,
  buildLiveTrainingEnrollmentTemplate,
} from './templates';

/**
 * Centralized Gmail SMTP Transactional Email Service (server-only).
 * Security controls:
 * - Enforces STARTTLS on port 587 with strict TLS certificate verification.
 * - Requires authenticated SMTP_USER + Google App Password (SMTP_APP_PASSWORD).
 * - Enforces EMAIL_FROM matches SMTP_USER to prevent sender spoofing.
 * - Rejects CR/LF header injection in email headers.
 * - Validates APP_URL (HTTPS in production, never trusts Host headers).
 * - Uses strict connection/socket timeouts; never logs secrets, bodies, or reset URLs.
 */

export type EmailCategory =
  | 'password_reset'
  | 'welcome'
  | 'enrollment_confirmation'
  | 'payment_confirmation'
  | 'payment_failure'
  | 'course_notification'
  | 'admin_notification'
  | 'website_enquiry';

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
  replyTo?: string;
}

export interface SendMailResult {
  sent: boolean;
  configured: boolean;
  messageId?: string;
  errorCode?: string;
}

const CR_LF_REGEX = /[\r\n]/;
const EMAIL_ADDRESS_REGEX = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

function extractAddress(fromHeader: string): string {
  const angleMatch = fromHeader.match(/<([^<>]+)>/);
  const addr = (angleMatch ? angleMatch[1] : fromHeader).trim().toLowerCase();
  return addr;
}

function hasHeaderInjection(value: string): boolean {
  return CR_LF_REGEX.test(value);
}

const CANONICAL_PRODUCTION_URL = 'https://www.ysminfotech.com';
const DISALLOWED_PRODUCTION_HOSTS = new Set(['ysmdemo.vercel.app']);

/**
 * Validate and return trusted application base URL from environment configuration.
 * Evaluates each candidate in priority order so an invalid/localhost value in one
 * variable does not prevent falling back to another valid HTTPS production origin.
 * In production (VERCEL_ENV === 'production' or non-preview NODE_ENV === 'production'),
 * demo Vercel origins (ysmdemo.vercel.app) are rejected and fall back safely to the
 * canonical production domain https://www.ysminfotech.com.
 * Never reads Host or X-Forwarded-Host headers.
 */
export function getAppBaseUrl(): string | null {
  const isProd = process.env.NODE_ENV === 'production';
  const isVercelPreview = process.env.VERCEL_ENV === 'preview';
  const isStrictProdEnv = isProd && !isVercelPreview;

  const candidates: Array<{ name: string; raw: string }> = [
    { name: 'APP_URL', raw: process.env.APP_URL?.trim() || '' },
    { name: 'NEXT_PUBLIC_APP_URL', raw: process.env.NEXT_PUBLIC_APP_URL?.trim() || '' },
    {
      name: 'VERCEL_PROJECT_PRODUCTION_URL',
      raw: process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim()
        ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL.trim().replace(/^https?:\/\//i, '')}`
        : '',
    },
    {
      name: 'VERCEL_URL',
      raw: process.env.VERCEL_URL?.trim()
        ? `https://${process.env.VERCEL_URL.trim().replace(/^https?:\/\//i, '')}`
        : '',
    },
  ];

  for (const candidate of candidates) {
    if (!candidate.raw) continue;
    try {
      const parsed = new URL(candidate.raw);
      if (isProd) {
        if (parsed.protocol !== 'https:') {
          console.warn(`[EMAIL_CONFIG] Skipping ${candidate.name}: non-HTTPS protocol in production.`);
          continue;
        }
        if (
          parsed.hostname === 'localhost' ||
          parsed.hostname === '127.0.0.1' ||
          parsed.hostname === '0.0.0.0' ||
          parsed.hostname === '[::1]' ||
          parsed.hostname === '::1'
        ) {
          console.warn(`[EMAIL_CONFIG] Skipping ${candidate.name}: localhost origin disallowed in production.`);
          continue;
        }
        if (
          isStrictProdEnv &&
          (DISALLOWED_PRODUCTION_HOSTS.has(parsed.hostname.toLowerCase()) ||
            parsed.hostname.toLowerCase().endsWith('.vercel.app'))
        ) {
          console.warn(`[EMAIL_CONFIG] Skipping ${candidate.name}: vercel.app origin disallowed in production.`);
          continue;
        }
      } else if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        console.warn(`[EMAIL_CONFIG] Skipping ${candidate.name}: unsupported URL protocol.`);
        continue;
      }

      return parsed.origin;
    } catch {
      console.warn(`[EMAIL_CONFIG] Skipping ${candidate.name}: malformed URL.`);
      continue;
    }
  }

  if (process.env.VERCEL_ENV === 'production') {
    return CANONICAL_PRODUCTION_URL;
  }

  return null;
}

export function getValidatedSmtpConfig(): SmtpConfig | null {
  const host = (process.env.SMTP_HOST || 'smtp.gmail.com').trim();
  const portRaw = (process.env.SMTP_PORT || '587').trim();
  const port = Number.parseInt(portRaw, 10);
  const secure = (process.env.SMTP_SECURE || 'false').trim().toLowerCase() === 'true';
  const user = process.env.SMTP_USER?.trim() || '';
  const pass = process.env.SMTP_APP_PASSWORD?.trim() || '';
  const from = (process.env.EMAIL_FROM || user).trim();
  const replyTo = process.env.EMAIL_REPLY_TO?.trim() || undefined;

  if (!host || !Number.isInteger(port) || port <= 0 || port > 65535) {
    return null;
  }
  if (!user || !pass || !from) {
    return null;
  }
  if (
    hasHeaderInjection(host) ||
    hasHeaderInjection(user) ||
    hasHeaderInjection(from) ||
    (replyTo && hasHeaderInjection(replyTo))
  ) {
    return null;
  }
  if (!EMAIL_ADDRESS_REGEX.test(user)) {
    return null;
  }

  const fromAddress = extractAddress(from);
  if (!EMAIL_ADDRESS_REGEX.test(fromAddress) || fromAddress !== user.toLowerCase()) {
    return null;
  }
  if (replyTo && !EMAIL_ADDRESS_REGEX.test(extractAddress(replyTo))) {
    return null;
  }

  return { host, port, secure, user, pass, from, replyTo };
}

export function isEmailConfigured(): boolean {
  return getValidatedSmtpConfig() !== null;
}

export function createSmtpTransporter(cfg: SmtpConfig): Transporter {
  return nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    requireTLS: !cfg.secure,
    auth: {
      user: cfg.user,
      pass: cfg.pass,
    },
    tls: {
      rejectUnauthorized: true,
      minVersion: 'TLSv1.2',
    },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });
}

export async function sendTransactionalEmail(params: {
  category: EmailCategory;
  toEmail: string;
  subject: string;
  html: string;
  text: string;
  replyToOverride?: string;
  transporterOverride?: Transporter;
  configOverride?: SmtpConfig;
}): Promise<SendMailResult> {
  const to = params.toEmail.trim().toLowerCase();
  if (!to || hasHeaderInjection(to) || !EMAIL_ADDRESS_REGEX.test(to)) {
    return { sent: false, configured: false, errorCode: 'INVALID_RECIPIENT' };
  }
  if (hasHeaderInjection(params.subject)) {
    return { sent: false, configured: false, errorCode: 'INVALID_SUBJECT' };
  }
  const replyToOverride = params.replyToOverride?.trim().toLowerCase();
  if (
    replyToOverride &&
    (hasHeaderInjection(replyToOverride) || !EMAIL_ADDRESS_REGEX.test(replyToOverride))
  ) {
    return { sent: false, configured: false, errorCode: 'INVALID_REPLY_TO' };
  }

  const cfg = params.configOverride ?? getValidatedSmtpConfig();
  if (!cfg) {
    return { sent: false, configured: false, errorCode: 'SMTP_NOT_CONFIGURED' };
  }

  const transporter = params.transporterOverride ?? createSmtpTransporter(cfg);

  const logoPath = path.join(process.cwd(), 'public', 'images', 'logo', 'ysm-brand-logo.png');
  const attachments: Array<{
    filename: string;
    path: string;
    cid: string;
    contentDisposition: 'inline';
    contentType: string;
  }> = [];

  if (params.html.includes(YSM_EMAIL_LOGO_CID)) {
    if (!fs.existsSync(logoPath)) {
      console.error('[EMAIL:logo] Missing official logo asset at public/images/logo/ysm-brand-logo.png.');
      return { sent: false, configured: true, errorCode: 'LOGO_ASSET_MISSING' };
    }
    attachments.push({
      filename: 'ysm-brand-logo.png',
      path: logoPath,
      cid: 'ysm-brand-logo@ysminfotech.com',
      contentDisposition: 'inline',
      contentType: 'image/png',
    });
  }

  try {
    const info = await transporter.sendMail({
      from: cfg.from,
      to,
      replyTo: replyToOverride || cfg.replyTo,
      subject: params.subject,
      html: params.html,
      text: params.text,
      attachments: attachments.length ? attachments : undefined,
    });
    console.info(`[EMAIL:${params.category}] Accepted by SMTP (messageId=${info.messageId}).`);
    return { sent: true, configured: true, messageId: info.messageId };
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || 'SMTP_SEND_FAILED')
        : 'SMTP_SEND_FAILED';
    console.error(`[EMAIL:${params.category}] SMTP delivery failed (${code}).`);
    return { sent: false, configured: true, errorCode: code };
  } finally {
    if (!params.transporterOverride && typeof transporter.close === 'function') {
      transporter.close();
    }
  }
}

export async function sendPasswordResetEmail(params: {
  toEmail: string;
  recipientName: string;
  otpCode: string;
}): Promise<SendMailResult> {
  const tpl = buildPasswordResetTemplate({
    recipientName: params.recipientName,
    otpCode: params.otpCode,
  });
  return await sendTransactionalEmail({
    category: 'password_reset',
    toEmail: params.toEmail,
    ...tpl,
  });
}

export async function sendWelcomeEmail(params: {
  toEmail: string;
  recipientName: string;
}): Promise<SendMailResult> {
  const baseUrl = getAppBaseUrl();
  if (!baseUrl) return { sent: false, configured: false, errorCode: 'APP_URL_MISSING' };
  const tpl = buildWelcomeTemplate({
    recipientName: params.recipientName,
    loginUrl: `${baseUrl}/login`,
  });
  return await sendTransactionalEmail({
    category: 'welcome',
    toEmail: params.toEmail,
    ...tpl,
  });
}

export async function sendEnrollmentConfirmationEmail(params: {
  toEmail: string;
  recipientName: string;
  courseTitle: string;
}): Promise<SendMailResult> {
  const baseUrl = getAppBaseUrl();
  if (!baseUrl) return { sent: false, configured: false, errorCode: 'APP_URL_MISSING' };
  const tpl = buildEnrollmentConfirmationTemplate({
    recipientName: params.recipientName,
    courseTitle: params.courseTitle,
    portalUrl: `${baseUrl}/learning`,
  });
  return await sendTransactionalEmail({
    category: 'enrollment_confirmation',
    toEmail: params.toEmail,
    ...tpl,
  });
}

export async function sendPaymentConfirmationEmail(params: {
  toEmail: string;
  recipientName: string;
  orderNumber: string;
  orderId?: string;
  amountInr: number;
  courseTitles: string[];
}): Promise<SendMailResult> {
  const baseUrl = getAppBaseUrl();
  if (!baseUrl) return { sent: false, configured: false, errorCode: 'APP_URL_MISSING' };
  const receiptUrl = params.orderId
    ? `${baseUrl}/api/learning/orders/${encodeURIComponent(params.orderId)}/receipt`
    : `${baseUrl}/learning/orders`;
  const tpl = buildPaymentConfirmationTemplate({
    recipientName: params.recipientName,
    orderNumber: params.orderNumber,
    amountInr: params.amountInr,
    courseTitles: params.courseTitles,
    portalUrl: `${baseUrl}/learning/my-courses`,
    receiptUrl,
  });
  return await sendTransactionalEmail({
    category: 'payment_confirmation',
    toEmail: params.toEmail,
    ...tpl,
  });
}

export async function sendPaymentFailureEmail(params: {
  toEmail: string;
  recipientName: string;
  orderNumber: string;
  reason?: string;
}): Promise<SendMailResult> {
  const baseUrl = getAppBaseUrl();
  if (!baseUrl) return { sent: false, configured: false, errorCode: 'APP_URL_MISSING' };
  const tpl = buildPaymentFailureTemplate({
    recipientName: params.recipientName,
    orderNumber: params.orderNumber,
    reason: params.reason,
    checkoutUrl: `${baseUrl}/checkout`,
  });
  return await sendTransactionalEmail({
    category: 'payment_failure',
    toEmail: params.toEmail,
    ...tpl,
  });
}

export async function sendCourseNotificationEmail(params: {
  toEmail: string;
  recipientName: string;
  courseTitle: string;
  headline: string;
  message: string;
  actionPath?: string;
}): Promise<SendMailResult> {
  const baseUrl = getAppBaseUrl();
  const actionUrl =
    baseUrl && params.actionPath && params.actionPath.startsWith('/')
      ? `${baseUrl}${params.actionPath}`
      : undefined;
  const tpl = buildCourseNotificationTemplate({
    recipientName: params.recipientName,
    courseTitle: params.courseTitle,
    headline: params.headline,
    message: params.message,
    actionUrl,
  });
  return await sendTransactionalEmail({
    category: 'course_notification',
    toEmail: params.toEmail,
    ...tpl,
  });
}

export async function sendAdminNotificationEmail(params: {
  toEmail: string;
  subject: string;
  headline: string;
  summaryLines: string[];
}): Promise<SendMailResult> {
  const tpl = buildAdminNotificationTemplate({
    subject: params.subject,
    headline: params.headline,
    summaryLines: params.summaryLines,
  });
  return await sendTransactionalEmail({
    category: 'admin_notification',
    toEmail: params.toEmail,
    ...tpl,
  });
}

export async function sendWebsiteEnquiryEmail(params: {
  name: string;
  mobile: string;
  email: string;
  submittedAt: string;
  transporterOverride?: Transporter;
  configOverride?: SmtpConfig;
}): Promise<SendMailResult> {
  const cfg = params.configOverride ?? getValidatedSmtpConfig();
  if (!cfg) {
    return { sent: false, configured: false, errorCode: "SMTP_NOT_CONFIGURED" };
  }
  const tpl = buildWebsiteEnquiryTemplate({
    name: params.name,
    mobile: params.mobile,
    email: params.email,
    submittedAt: params.submittedAt,
  });
  return await sendTransactionalEmail({
    category: "website_enquiry",
    toEmail: cfg.user,
    replyToOverride: params.email,
    ...tpl,
    transporterOverride: params.transporterOverride,
    configOverride: cfg,
  });
}

export async function sendOrderConfirmationEmail(params: {
  toEmail: string;
  recipientName: string;
  orderNumber: string;
  amountInr: number;
  courseTitles: string[];
}): Promise<SendMailResult> {
  const baseUrl = getAppBaseUrl() || "https://ysminfotech.com";
  const tpl = buildOrderConfirmationTemplate({
    recipientName: params.recipientName,
    orderNumber: params.orderNumber,
    amountInr: params.amountInr,
    courseTitles: params.courseTitles,
    ordersUrl: `${baseUrl}/learning/orders`,
  });
  return await sendTransactionalEmail({
    category: "course_notification",
    toEmail: params.toEmail,
    ...tpl,
  });
}

export async function sendPaymentVerificationPendingEmail(params: {
  toEmail: string;
  recipientName: string;
  orderNumber: string;
}): Promise<SendMailResult> {
  const baseUrl = getAppBaseUrl() || "https://ysminfotech.com";
  const tpl = buildPaymentVerificationPendingTemplate({
    recipientName: params.recipientName,
    orderNumber: params.orderNumber,
    ordersUrl: `${baseUrl}/learning/orders`,
  });
  return await sendTransactionalEmail({
    category: "course_notification",
    toEmail: params.toEmail,
    ...tpl,
  });
}

export async function sendRefundInitiatedEmail(params: {
  toEmail: string;
  recipientName: string;
  orderNumber: string;
  amountInr: number;
  reason?: string;
}): Promise<SendMailResult> {
  const baseUrl = getAppBaseUrl() || "https://ysminfotech.com";
  const tpl = buildRefundInitiatedTemplate({
    recipientName: params.recipientName,
    orderNumber: params.orderNumber,
    amountInr: params.amountInr,
    reason: params.reason,
    ordersUrl: `${baseUrl}/learning/orders`,
  });
  return await sendTransactionalEmail({
    category: "course_notification",
    toEmail: params.toEmail,
    ...tpl,
  });
}

export async function sendRefundCompletedEmail(params: {
  toEmail: string;
  recipientName: string;
  orderNumber: string;
  amountInr: number;
}): Promise<SendMailResult> {
  const baseUrl = getAppBaseUrl() || "https://ysminfotech.com";
  const tpl = buildRefundCompletedTemplate({
    recipientName: params.recipientName,
    orderNumber: params.orderNumber,
    amountInr: params.amountInr,
    ordersUrl: `${baseUrl}/learning/orders`,
  });
  return await sendTransactionalEmail({
    category: "course_notification",
    toEmail: params.toEmail,
    ...tpl,
  });
}

export async function sendSupportRequestReceivedEmail(params: {
  toEmail: string;
  recipientName: string;
  referenceCode: string;
  orderNumber: string;
  categoryLabel: string;
}): Promise<SendMailResult> {
  const baseUrl = getAppBaseUrl() || "https://ysminfotech.com";
  const tpl = buildSupportRequestReceivedTemplate({
    recipientName: params.recipientName,
    referenceCode: params.referenceCode,
    orderNumber: params.orderNumber,
    categoryLabel: params.categoryLabel,
    ordersUrl: `${baseUrl}/learning/orders`,
  });
  return await sendTransactionalEmail({
    category: "course_notification",
    toEmail: params.toEmail,
    ...tpl,
  });
}

export async function sendAdminLifecycleAlertEmail(params: {
  title: string;
  summary: string;
  details: string[];
  actionLabel?: string;
  actionPath?: string;
  configOverride?: SmtpConfig;
  transporterOverride?: Transporter;
}): Promise<SendMailResult> {
  const cfg = params.configOverride ?? getValidatedSmtpConfig();
  if (!cfg) {
    return { sent: false, configured: false, errorCode: "SMTP_NOT_CONFIGURED" };
  }
  const baseUrl = getAppBaseUrl() || "https://ysminfotech.com";
  const actionUrl = params.actionPath
    ? `${baseUrl}${params.actionPath.startsWith("/") ? params.actionPath : `/${params.actionPath}`}`
    : `${baseUrl}/admin/notifications`;
  const tpl = buildAdminNotificationTemplate({
    subject: `[YSM LMS Alert] ${params.title}`,
    headline: params.title,
    summaryLines: [
      params.summary,
      ...params.details,
      `${params.actionLabel || 'Open Admin Portal'}: ${actionUrl}`,
    ],
  });
  const res = await sendTransactionalEmail({
    category: "admin_notification",
    toEmail: cfg.user,
    ...tpl,
    transporterOverride: params.transporterOverride,
    configOverride: cfg,
  });
  if (!res.sent) {
    console.warn(`[ADMIN_ALERT_DELIVERY_FAILED] title="${params.title}" code=${res.errorCode || 'UNKNOWN'}`);
  }
  return res;
}

export async function sendMfaSecurityAlertEmail(params: {
  toEmail: string;
  recipientName: string;
  eventTitle: string;
  eventDetail: string;
}): Promise<SendMailResult> {
  const tpl = buildAdminNotificationTemplate({
    subject: `YSM Infotech Security Notice: ${params.eventTitle}`,
    headline: params.eventTitle,
    summaryLines: [
      `Hello ${params.recipientName},`,
      params.eventDetail,
      'If you did not initiate this change, please reset your password immediately and contact YSM Infotech support.',
    ],
  });
  return await sendTransactionalEmail({
    category: 'password_reset',
    toEmail: params.toEmail,
    ...tpl,
  });
}

export async function sendLoginMfaOtpEmail(params: {
  toEmail: string;
  recipientName: string;
  otpCode: string;
}): Promise<SendMailResult> {
  const tpl = buildAdminNotificationTemplate({
    subject: 'YSM Infotech LMS — Your Login Verification Code',
    headline: 'Two-Factor Sign-In Verification',
    summaryLines: [
      `Hello ${params.recipientName},`,
      `Your 6-digit login verification code is: ${params.otpCode}`,
      'This code expires in 5 minutes and can only be used once. Do not share it with anyone.',
    ],
  });
  return await sendTransactionalEmail({
    category: 'password_reset',
    toEmail: params.toEmail,
    ...tpl,
  });
}

const recentEmailKeys = new Map<string, number>();

async function sendEmailWithIdempotencyAndRetry(params: {
  idempotencyKey?: string;
  category: EmailCategory;
  toEmail: string;
  subject: string;
  html: string;
  text: string;
}): Promise<SendMailResult> {
  const now = Date.now();
  if (params.idempotencyKey) {
    const prev = recentEmailKeys.get(params.idempotencyKey);
    if (prev && now - prev < 60_000) {
      return { sent: true, configured: true, messageId: 'deduped' };
    }
  }

  let lastResult: SendMailResult = { sent: false, configured: false };
  for (let attempt = 1; attempt <= 2; attempt++) {
    lastResult = await sendTransactionalEmail({
      category: params.category,
      toEmail: params.toEmail,
      subject: params.subject,
      html: params.html,
      text: params.text,
    });
    if (lastResult.sent || !lastResult.configured) {
      break;
    }
  }

  if (lastResult.sent && params.idempotencyKey) {
    recentEmailKeys.set(params.idempotencyKey, Date.now());
  }
  return lastResult;
}

export async function sendStudentInvitationEmail(params: {
  toEmail: string;
  recipientName: string;
  activationUrl: string;
  idempotencyKey?: string;
}): Promise<SendMailResult> {
  const baseUrl = getAppBaseUrl();
  if (!baseUrl) return { sent: false, configured: false, errorCode: 'APP_URL_MISSING' };
  const tpl = buildStudentInvitationTemplate({
    recipientName: params.recipientName,
    activationUrl: params.activationUrl,
    portalUrl: `${baseUrl}/login`,
    supportEmail: process.env.SMTP_USER || 'support@ysminfotech.com',
  });
  return await sendEmailWithIdempotencyAndRetry({
    idempotencyKey: params.idempotencyKey,
    category: 'welcome',
    toEmail: params.toEmail,
    ...tpl,
  });
}

export async function sendStudentEmailConfirmationEmail(params: {
  toEmail: string;
  recipientName: string;
  confirmationUrl: string;
  idempotencyKey?: string;
}): Promise<SendMailResult> {
  const baseUrl = getAppBaseUrl();
  if (!baseUrl) return { sent: false, configured: false, errorCode: 'APP_URL_MISSING' };
  const tpl = buildEmailConfirmationTemplate({
    recipientName: params.recipientName,
    confirmationUrl: params.confirmationUrl,
    portalUrl: `${baseUrl}/login`,
    supportEmail: process.env.SMTP_USER || 'support@ysminfotech.com',
  });
  return await sendEmailWithIdempotencyAndRetry({
    idempotencyKey: params.idempotencyKey,
    category: 'welcome',
    toEmail: params.toEmail,
    ...tpl,
  });
}

export async function sendELearningEnrollmentEmail(params: {
  toEmail: string;
  recipientName: string;
  courseTitle: string;
  idempotencyKey?: string;
}): Promise<SendMailResult> {
  const baseUrl = getAppBaseUrl();
  if (!baseUrl) return { sent: false, configured: false, errorCode: 'APP_URL_MISSING' };
  const tpl = buildELearningEnrollmentTemplate({
    recipientName: params.recipientName,
    courseTitle: params.courseTitle,
    portalUrl: `${baseUrl}/learning/my-courses`,
  });
  return await sendEmailWithIdempotencyAndRetry({
    idempotencyKey: params.idempotencyKey,
    category: 'enrollment_confirmation',
    toEmail: params.toEmail,
    ...tpl,
  });
}

export async function sendLiveTrainingEnrollmentEmail(params: {
  toEmail: string;
  recipientName: string;
  courseTitle: string;
  batchCode: string;
  batchTitle: string;
  instructorName?: string;
  scheduleDescription?: string;
  idempotencyKey?: string;
}): Promise<SendMailResult> {
  const baseUrl = getAppBaseUrl();
  if (!baseUrl) return { sent: false, configured: false, errorCode: 'APP_URL_MISSING' };
  const tpl = buildLiveTrainingEnrollmentTemplate({
    recipientName: params.recipientName,
    courseTitle: params.courseTitle,
    batchCode: params.batchCode,
    batchTitle: params.batchTitle,
    instructorName: params.instructorName,
    scheduleDescription: params.scheduleDescription,
    portalUrl: `${baseUrl}/learning/my-courses`,
  });
  return await sendEmailWithIdempotencyAndRetry({
    idempotencyKey: params.idempotencyKey,
    category: 'enrollment_confirmation',
    toEmail: params.toEmail,
    ...tpl,
  });
}
