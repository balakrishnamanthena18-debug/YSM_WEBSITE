import crypto from 'node:crypto';
import { getPool } from '@/lib/db/postgres';

export type AdminNotificationEventType =
  | 'NEW_REGISTRATION'
  | 'PAYMENT_FAILED'
  | 'PAYMENT_CAPTURED'
  | 'PAYMENT_VERIFICATION_PENDING'
  | 'PAYMENT_SUPPORT_REQUEST'
  | 'REFUND_COMPLETED';

export interface AdminNotificationItem {
  id: string;
  eventType: AdminNotificationEventType;
  title: string;
  message: string;
  studentId: string | null;
  orderId: string | null;
  paymentAttemptId: string | null;
  linkUrl: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

function isUndefinedTableError(err: unknown): boolean {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';
  return code === '42P01';
}

export async function recordAdminNotification(params: {
  dedupeKey: string;
  eventType: AdminNotificationEventType;
  title: string;
  message: string;
  studentId?: string | null;
  orderId?: string | null;
  paymentAttemptId?: string | null;
  linkUrl?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<{ inserted: boolean }> {
  const pool = getPool();
  if (!pool) return { inserted: false };

  const id = `anot_${crypto.randomBytes(8).toString('hex')}`;
  try {
    const res = await pool.query<{ id: string }>(
      `INSERT INTO public.admin_notifications
         (id, dedupe_key, event_type, title, message, student_id, order_id, payment_attempt_id, link_url, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (dedupe_key) DO NOTHING
       RETURNING id`,
      [
        id,
        params.dedupeKey,
        params.eventType,
        params.title.slice(0, 255),
        params.message,
        params.studentId || null,
        params.orderId || null,
        params.paymentAttemptId || null,
        params.linkUrl || null,
        params.metadata ? JSON.stringify(params.metadata) : null,
      ]
    );
    return { inserted: res.rows.length > 0 };
  } catch (err) {
    if (isUndefinedTableError(err)) {
      return { inserted: false };
    }
    console.warn('recordAdminNotification non-fatal error:', err);
    return { inserted: false };
  }
}

export async function getAdminNotifications(limit = 50): Promise<{
  items: AdminNotificationItem[];
  unreadCount: number;
  migrationPending: boolean;
}> {
  const pool = getPool();
  if (!pool) return { items: [], unreadCount: 0, migrationPending: false };

  const safeLimit = Math.min(Math.max(1, Math.trunc(limit)), 100);

  try {
    const [rowsRes, unreadRes] = await Promise.all([
      pool.query<{
        id: string;
        event_type: AdminNotificationEventType;
        title: string;
        message: string;
        student_id: string | null;
        order_id: string | null;
        payment_attempt_id: string | null;
        link_url: string | null;
        is_read: boolean;
        read_at: Date | null;
        created_at: Date;
      }>(
        `SELECT id, event_type, title, message, student_id, order_id, payment_attempt_id,
                link_url, is_read, read_at, created_at
         FROM public.admin_notifications
         ORDER BY created_at DESC
         LIMIT $1`,
        [safeLimit]
      ),
      pool.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM public.admin_notifications WHERE is_read = FALSE`
      ),
    ]);

    return {
      items: rowsRes.rows.map((r) => ({
        id: r.id,
        eventType: r.event_type,
        title: r.title,
        message: r.message,
        studentId: r.student_id,
        orderId: r.order_id,
        paymentAttemptId: r.payment_attempt_id,
        linkUrl: r.link_url,
        isRead: r.is_read,
        readAt: r.read_at ? new Date(r.read_at).toISOString() : null,
        createdAt: new Date(r.created_at).toISOString(),
      })),
      unreadCount: Number(unreadRes.rows[0]?.cnt || 0),
      migrationPending: false,
    };
  } catch (err) {
    if (!isUndefinedTableError(err)) throw err;

    // Graceful read-only synthesis from existing audit_logs + payment_attempts + payment_support_requests
    const [regRes, attRes, supRes] = await Promise.all([
      pool.query<{ id: string; name: string; email: string; created_at: Date }>(
        `SELECT id, name, email, created_at
         FROM public.users
         WHERE role = 'student'
         ORDER BY created_at DESC
         LIMIT 15`
      ),
      pool.query<{
        id: string;
        order_id: string;
        user_id: string;
        attempt_number: number;
        status: string;
        error_description: string | null;
        updated_at: Date;
        student_name: string;
        order_number: string;
        total_amount: string;
      }>(
        `SELECT pa.id, pa.order_id, pa.user_id, pa.attempt_number, pa.status, pa.error_description,
                pa.updated_at, u.name AS student_name, o.order_number, o.total_amount::text
         FROM public.payment_attempts pa
         JOIN public.users u ON u.id = pa.user_id
         JOIN public.orders o ON o.id = pa.order_id
         WHERE pa.status IN ('failed', 'captured', 'pending', 'authorized')
         ORDER BY pa.updated_at DESC
         LIMIT 20`
      ).catch(() => ({ rows: [] as never[] })),
      pool.query<{
        id: string;
        reference_code: string;
        user_id: string;
        order_id: string;
        category: string;
        created_at: Date;
        student_name: string;
      }>(
        `SELECT sr.id, sr.reference_code, sr.user_id, sr.order_id, sr.category, sr.created_at, u.name AS student_name
         FROM public.payment_support_requests sr
         JOIN public.users u ON u.id = sr.user_id
         ORDER BY sr.created_at DESC
         LIMIT 10`
      ).catch(() => ({ rows: [] as never[] })),
    ]);

    const synthesized: AdminNotificationItem[] = [];
    for (const u of regRes.rows) {
      synthesized.push({
        id: `syn_reg_${u.id}`,
        eventType: 'NEW_REGISTRATION',
        title: `New student registered: ${u.name}`,
        message: `${u.email} created a student account.`,
        studentId: u.id,
        orderId: null,
        paymentAttemptId: null,
        linkUrl: `/admin/students/${u.id}`,
        isRead: false,
        readAt: null,
        createdAt: new Date(u.created_at).toISOString(),
      });
    }
    for (const a of attRes.rows) {
      const eventType: AdminNotificationEventType =
        a.status === 'captured'
          ? 'PAYMENT_CAPTURED'
          : a.status === 'failed'
          ? 'PAYMENT_FAILED'
          : 'PAYMENT_VERIFICATION_PENDING';
      synthesized.push({
        id: `syn_att_${a.id}`,
        eventType,
        title:
          eventType === 'PAYMENT_CAPTURED'
            ? `Payment captured: ${a.order_number}`
            : eventType === 'PAYMENT_FAILED'
            ? `Payment failed: ${a.order_number} (Attempt #${a.attempt_number})`
            : `Payment verification pending: ${a.order_number}`,
        message: `${a.student_name} • INR ${Number(a.total_amount).toLocaleString('en-IN')}${
          a.error_description ? ` • ${a.error_description}` : ''
        }`,
        studentId: a.user_id,
        orderId: a.order_id,
        paymentAttemptId: a.id,
        linkUrl: `/admin/payments`,
        isRead: false,
        readAt: null,
        createdAt: new Date(a.updated_at).toISOString(),
      });
    }
    for (const s of supRes.rows) {
      synthesized.push({
        id: `syn_sup_${s.id}`,
        eventType: 'PAYMENT_SUPPORT_REQUEST',
        title: `Payment support request ${s.reference_code}`,
        message: `${s.student_name} • ${s.category.replace(/_/g, ' ')}`,
        studentId: s.user_id,
        orderId: s.order_id,
        paymentAttemptId: null,
        linkUrl: `/admin/payments`,
        isRead: false,
        readAt: null,
        createdAt: new Date(s.created_at).toISOString(),
      });
    }

    synthesized.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const sliced = synthesized.slice(0, safeLimit);

    return {
      items: sliced,
      unreadCount: sliced.length,
      migrationPending: true,
    };
  }
}

export async function markAdminNotificationRead(id: string): Promise<boolean> {
  const pool = getPool();
  if (!pool) return false;
  try {
    const res = await pool.query(
      `UPDATE public.admin_notifications
       SET is_read = TRUE, read_at = COALESCE(read_at, NOW())
       WHERE id = $1`,
      [id]
    );
    return (res.rowCount ?? 0) > 0;
  } catch (err) {
    if (isUndefinedTableError(err)) return false;
    throw err;
  }
}

export async function markAllAdminNotificationsRead(): Promise<boolean> {
  const pool = getPool();
  if (!pool) return false;
  try {
    await pool.query(
      `UPDATE public.admin_notifications
       SET is_read = TRUE, read_at = COALESCE(read_at, NOW())
       WHERE is_read = FALSE`
    );
    return true;
  } catch (err) {
    if (isUndefinedTableError(err)) return false;
    throw err;
  }
}
