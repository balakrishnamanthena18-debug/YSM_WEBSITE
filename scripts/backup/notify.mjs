import nodemailer from 'nodemailer';
import { redactSecrets } from './security.mjs';

/**
 * Sends a backup status notification via Gmail SMTP (or injected transportFactory for tests).
 * Never logs or includes secrets or database connection URIs.
 */
export async function sendBackupNotification({
  status,
  runId,
  summary,
  errorMessage,
  secretValues = [],
  smtpConfig = null,
  transportFactory = null,
}) {
  const safeError = errorMessage ? redactSecrets(errorMessage, secretValues) : undefined;
  const subject =
    status === 'SUCCESS'
      ? `[YSM LMS Backup] SUCCESS — ${runId}`
      : `[YSM LMS Backup] FAILURE ALERT — ${runId}`;

  const lines = [
    `YSM INFOTECH LMS — BACKUP ${status}`,
    `Run ID: ${runId}`,
    `Timestamp: ${new Date().toISOString()}`,
    ...(summary?.tier ? [`GFS Tier: ${summary.tier}`] : []),
    ...(summary?.database ? [`DB Dump SHA-256: ${summary.database.dumpSha256}`] : []),
    ...(summary?.storage
      ? [`Storage Objects: ${summary.storage.objectCount} (${summary.storage.totalRawBytes} bytes)`]
      : []),
    ...(safeError ? [`Error: ${safeError}`] : []),
  ];
  const text = lines.join('\n');

  const cfg = smtpConfig || {
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: Number.parseInt(process.env.SMTP_PORT || '587', 10),
    secure: (process.env.SMTP_SECURE || 'false').toLowerCase() === 'true',
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_APP_PASSWORD || '',
    from: process.env.EMAIL_FROM || process.env.SMTP_USER || '',
    to: process.env.ADMIN_ALERT_EMAIL || process.env.SMTP_USER || '',
  };

  if (!cfg.user || !cfg.pass || !cfg.to) {
    return { sent: false, configured: false, subject, text };
  }

  const transporter = transportFactory
    ? transportFactory(cfg)
    : nodemailer.createTransport({
        host: cfg.host,
        port: cfg.port,
        secure: cfg.secure,
        requireTLS: !cfg.secure,
        auth: { user: cfg.user, pass: cfg.pass },
        tls: {
          rejectUnauthorized: true,
          minVersion: 'TLSv1.2',
        },
        connectionTimeout: 10_000,
        socketTimeout: 15_000,
      });

  const info = await transporter.sendMail({
    from: cfg.from,
    to: cfg.to,
    subject,
    text,
  });

  return { sent: true, configured: true, messageId: info?.messageId, subject, text };
}
