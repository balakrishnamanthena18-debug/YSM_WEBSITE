import crypto from 'node:crypto';
import { hashPassword } from '@/lib/auth/crypto';
import { query, withTransaction } from '@/lib/db/postgres';
import type { User } from '@/lib/db/schema';

const INVITE_TTL_HOURS = 24;

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export async function hasPendingStudentActivation(userId: string): Promise<boolean> {
  const rows = await query<{ id: string }>(
    `SELECT id
     FROM public.password_reset_tokens
     WHERE user_id = $1
       AND id LIKE 'inv_%'
       AND used_at IS NULL
     LIMIT 1;`,
    [userId]
  );
  if (rows.length > 0) return true;

  const outboxTbl = await query<{ tbl: string | null }>(
    `SELECT to_regclass('public.email_outbox')::text AS tbl;`
  );
  if (!outboxTbl[0]?.tbl) return false;

  const pendingOutbox = await query<{ id: string }>(
    `SELECT id
     FROM public.email_outbox
     WHERE template_key IN ('student_invitation', 'student_email_confirmation')
       AND status IN ('pending', 'processing')
       AND payload->>'userId' = $1
     LIMIT 1;`,
    [userId]
  );
  return pendingOutbox.length > 0;
}

export async function issueStudentActivationToken(userId: string): Promise<{
  rawToken: string;
  tokenId: string;
  expiresAt: string;
}> {
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashToken(rawToken);
  const tokenId = `inv_${crypto.randomBytes(12).toString('hex')}`;
  const expiresAt = new Date(Date.now() + INVITE_TTL_HOURS * 60 * 60 * 1000).toISOString();

  await withTransaction(async (client) => {
    await client.query(
      `UPDATE public.password_reset_tokens
       SET used_at = NOW()
       WHERE user_id = $1 AND id LIKE 'inv_%' AND used_at IS NULL;`,
      [userId]
    );
    await client.query(
      `INSERT INTO public.password_reset_tokens (id, user_id, token_hash, expires_at, created_at)
       VALUES ($1, $2, $3, $4, NOW());`,
      [tokenId, userId, tokenHash, expiresAt]
    );
  });

  return { rawToken, tokenId, expiresAt };
}

export async function invalidateStudentActivationToken(
  tokenId: string,
  userId: string
): Promise<void> {
  await query(
    `UPDATE public.password_reset_tokens
     SET used_at = NOW()
     WHERE id = $1 AND user_id = $2 AND used_at IS NULL;`,
    [tokenId, userId]
  );
}

export async function createInvitedStudentAccount(params: {
  email: string;
  name?: string;
}): Promise<{
  user: User;
  rawToken: string;
  expiresAt: string;
}> {
  const cleanEmail = params.email.trim().toLowerCase();
  const defaultName =
    params.name?.trim() ||
    cleanEmail
      .split('@')[0]
      .replace(/[._-]+/g, ' ')
      .replace(/\b\w/g, (ch) => ch.toUpperCase()) ||
    'YSM Student';

  // Generate an unguessable random credential so password login is impossible until activated
  const placeholderSecret = crypto.randomBytes(48).toString('base64url');
  const { hash, salt } = hashPassword(placeholderSecret);

  const userId = `usr_${crypto.randomBytes(12).toString('hex')}`;
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashToken(rawToken);
  const tokenId = `inv_${crypto.randomBytes(12).toString('hex')}`;
  const expiresAt = new Date(Date.now() + INVITE_TTL_HOURS * 60 * 60 * 1000).toISOString();
  const now = new Date().toISOString();

  await withTransaction(async (client) => {
    await client.query(
      `INSERT INTO public.users (id, email, password_hash, salt, name, role, is_active, session_version, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, 'student', FALSE, 1, NOW(), NOW());`,
      [userId, cleanEmail, hash, salt, defaultName]
    );
    await client.query(
      `INSERT INTO public.password_reset_tokens (id, user_id, token_hash, expires_at, created_at)
       VALUES ($1, $2, $3, $4, NOW());`,
      [tokenId, userId, tokenHash, expiresAt]
    );
  });

  return {
    user: {
      id: userId,
      email: cleanEmail,
      passwordHash: hash,
      salt,
      name: defaultName,
      role: 'student',
      isActive: false,
      sessionVersion: 1,
      createdAt: now,
      updatedAt: now,
    },
    rawToken,
    expiresAt,
  };
}

export async function validateStudentActivationToken(rawToken: string): Promise<{
  valid: boolean;
  reason?: 'INVALID' | 'EXPIRED' | 'USED';
  email?: string;
  name?: string;
}> {
  if (!rawToken || rawToken.trim().length < 16) {
    return { valid: false, reason: 'INVALID' };
  }
  const tokenHash = hashToken(rawToken.trim());
  const rows = await query<{
    id: string;
    used_at: string | null;
    expires_at: string;
    email: string;
    name: string;
  }>(
    `SELECT t.id, t.used_at, t.expires_at, u.email, u.name
     FROM public.password_reset_tokens t
     JOIN public.users u ON u.id = t.user_id
     WHERE t.token_hash = $1
       AND t.id LIKE 'inv_%'
     LIMIT 1;`,
    [tokenHash]
  );

  if (rows.length === 0) return { valid: false, reason: 'INVALID' };
  const row = rows[0];
  if (row.used_at) return { valid: false, reason: 'USED' };
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    return { valid: false, reason: 'EXPIRED' };
  }

  return { valid: true, email: row.email, name: row.name };
}

export async function activateStudentAccountWithToken(params: {
  rawToken: string;
  newPassword: string;
}): Promise<{
  success: boolean;
  error?: string;
  userId?: string;
  email?: string;
}> {
  const token = params.rawToken?.trim() || '';
  if (token.length < 16) {
    return { success: false, error: 'Activation link is invalid or malformed.' };
  }
  if (!params.newPassword || params.newPassword.length < 8) {
    return { success: false, error: 'Password must be at least 8 characters long.' };
  }

  const tokenHash = hashToken(token);
  const { hash, salt } = hashPassword(params.newPassword);

  return await withTransaction(async (client) => {
    const tokRes = await client.query<{
      id: string;
      user_id: string;
      used_at: string | null;
      expires_at: string;
      email: string;
    }>(
      `SELECT t.id, t.user_id, t.used_at, t.expires_at, u.email
       FROM public.password_reset_tokens t
       JOIN public.users u ON u.id = t.user_id
       WHERE t.token_hash = $1
         AND t.id LIKE 'inv_%'
       FOR UPDATE OF t;`,
      [tokenHash]
    );

    if (tokRes.rows.length === 0) {
      return { success: false, error: 'Activation link is invalid.' };
    }
    const tok = tokRes.rows[0];
    if (tok.used_at) {
      return { success: false, error: 'This activation link has already been used.' };
    }
    if (new Date(tok.expires_at).getTime() <= Date.now()) {
      return {
        success: false,
        error: 'This activation link has expired. Please ask an administrator to resend confirmation.',
      };
    }

    await client.query(
      `UPDATE public.password_reset_tokens
       SET used_at = NOW()
       WHERE id = $1;`,
      [tok.id]
    );

    await client.query(
      `UPDATE public.users
       SET password_hash = $2,
           salt = $3,
           is_active = TRUE,
           session_version = session_version + 1,
           updated_at = NOW()
       WHERE id = $1;`,
      [tok.user_id, hash, salt]
    );

    return { success: true, userId: tok.user_id, email: tok.email };
  });
}
