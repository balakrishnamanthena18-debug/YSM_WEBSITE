import crypto from 'node:crypto';
import {
  isPostgresConfigured,
  isStrictPostgresRuntime,
  query,
  withTransaction,
} from '@/lib/db/postgres';
import { UserRole } from '@/lib/db/schema';
import { generateOtpCode, hashOtpCode } from './crypto';
import { sendLoginMfaOtpEmail, type SendMailResult } from '@/lib/email/mailer';
import {
  buildOtpAuthUri,
  decryptTotpSecret,
  encryptTotpSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  verifyTotpCode,
} from './totp';

export type SessionRevokeReason =
  | 'LOGOUT'
  | 'REPLACED_BY_NEW_LOGIN'
  | 'PASSWORD_RESET'
  | 'ADMIN_REVOKED'
  | 'ACCOUNT_DEACTIVATED'
  | 'MFA_CHANGED';

export type MfaChallengePurpose = 'LOGIN_VERIFY' | 'LOGIN_ENROLL' | 'MFA_RESET';

export interface ActiveSessionRecord {
  id: string;
  userId: string;
  deviceLabel: string | null;
  createdAt: string;
  lastActivityAt: string;
  expiresAt: string;
}

export interface StudentSecuritySummary {
  schemaReady: boolean;
  activeSession: ActiveSessionRecord | null;
  mfa: {
    isEnabled: boolean;
    enrolledAt: string | null;
    lastVerifiedAt: string | null;
    activeRecoveryCodesCount: number;
  };
}

export function hashOpaqueToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

export function hashIpPrivacy(ip?: string): string | null {
  if (!ip || ip === 'unknown') return null;
  return crypto.createHash('sha256').update(`ysm-ip:${ip}`, 'utf8').digest('hex');
}

export function parseDeviceLabel(userAgent?: string | null): string {
  const ua = (userAgent || '').trim();
  if (!ua) return 'Unknown device';

  let browser = 'Browser';
  if (ua.includes('Edg/')) browser = 'Edge';
  else if (ua.includes('Chrome/') && !ua.includes('Chromium/')) browser = 'Chrome';
  else if (ua.includes('Firefox/')) browser = 'Firefox';
  else if (ua.includes('Safari/') && !ua.includes('Chrome/')) browser = 'Safari';

  let os = 'Unknown OS';
  if (ua.includes('iPhone') || ua.includes('iPad')) os = 'iOS';
  else if (ua.includes('Android')) os = 'Android';
  else if (ua.includes('Mac OS X') || ua.includes('Macintosh')) os = 'macOS';
  else if (ua.includes('Windows')) os = 'Windows';
  else if (ua.includes('Linux')) os = 'Linux';

  return `${browser} on ${os}`;
}

// -----------------------------------------------------------------------------
// Schema Availability Check (safe pre-migration guard)
// -----------------------------------------------------------------------------
let cachedSchemaCheck: { ready: boolean; checkedAt: number } | null = null;

export async function isSingleSessionMfaSchemaReady(): Promise<boolean> {
  if (!isPostgresConfigured() && !isStrictPostgresRuntime()) {
    return false;
  }

  const now = Date.now();
  if (cachedSchemaCheck && now - cachedSchemaCheck.checkedAt < 60_000) {
    return cachedSchemaCheck.ready;
  }

  try {
    const rows = await query<{
      sessions_tbl: string | null;
      mfa_tbl: string | null;
      codes_tbl: string | null;
      challenges_tbl: string | null;
    }>(
      `SELECT
        to_regclass('public.user_sessions') AS sessions_tbl,
        to_regclass('public.user_mfa') AS mfa_tbl,
        to_regclass('public.user_mfa_recovery_codes') AS codes_tbl,
        to_regclass('public.mfa_challenges') AS challenges_tbl;`
    );
    const row = rows[0];
    const ready = Boolean(
      row?.sessions_tbl && row?.mfa_tbl && row?.codes_tbl && row?.challenges_tbl
    );
    cachedSchemaCheck = { ready, checkedAt: now };
    return ready;
  } catch {
    return false;
  }
}

export function resetSingleSessionMfaSchemaCache(): void {
  cachedSchemaCheck = null;
}

// -----------------------------------------------------------------------------
// In-memory store for non-Postgres local dev / unit tests ONLY
// -----------------------------------------------------------------------------
interface MemSession {
  id: string;
  userId: string;
  tokenHash: string;
  enforceSingleSession: boolean;
  deviceLabel: string;
  userAgent: string | null;
  createdAt: number;
  lastActivityAt: number;
  expiresAt: number;
  revokedAt: number | null;
  revokeReason: SessionRevokeReason | null;
}

interface MemMfa {
  userId: string;
  totpSecretEncrypted: string;
  isEnabled: boolean;
  enrolledAt: string | null;
  lastVerifiedAt: string | null;
  lastUsedStep: number | null;
}

interface MemRecoveryCode {
  id: string;
  userId: string;
  codeHash: string;
  usedAt: string | null;
}

interface MemChallenge {
  id: string;
  userId: string;
  tokenHash: string;
  purpose: MfaChallengePurpose;
  failedAttempts: number;
  maxAttempts: number;
  expiresAt: number;
  consumedAt: number | null;
}

const memSessions = new Map<string, MemSession>();
const memMfa = new Map<string, MemMfa>();
const memRecoveryCodes = new Map<string, MemRecoveryCode[]>();
const memChallenges = new Map<string, MemChallenge>();

function shouldUsePostgresStore(): boolean {
  return isPostgresConfigured() || isStrictPostgresRuntime();
}

// -----------------------------------------------------------------------------
// Single Active Session Management
// -----------------------------------------------------------------------------

export async function createDatabaseSession(params: {
  userId: string;
  role: UserRole;
  rawSessionId: string;
  userAgent?: string | null;
  ipAddress?: string | null;
  expiresAtSeconds: number;
}): Promise<{ sessionId: string; replacedPrevious: boolean }> {
  const tokenHash = hashOpaqueToken(params.rawSessionId);
  const enforceSingle = params.role === 'student';
  const deviceLabel = parseDeviceLabel(params.userAgent);
  const id = `sess_${crypto.randomBytes(12).toString('hex')}`;

  if (shouldUsePostgresStore()) {
    const schemaReady = await isSingleSessionMfaSchemaReady();
    if (!schemaReady) {
      return { sessionId: id, replacedPrevious: false };
    }

    return await withTransaction(async (client) => {
      // Lock the user row to serialize concurrent login attempts for the same account
      await client.query(`SELECT id FROM users WHERE id = $1 FOR UPDATE;`, [params.userId]);

      let replacedPrevious = false;
      if (enforceSingle) {
        const revRes = await client.query(
          `UPDATE user_sessions
           SET revoked_at = NOW(),
               revoke_reason = 'REPLACED_BY_NEW_LOGIN'
           WHERE user_id = $1 AND revoked_at IS NULL AND enforce_single_session = TRUE
           RETURNING id;`,
          [params.userId]
        );
        replacedPrevious = revRes.rows.length > 0;
      }

      await client.query(
        `INSERT INTO user_sessions (
           id, user_id, session_token_hash, enforce_single_session,
           device_label, user_agent, ip_hash, expires_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, to_timestamp($8));`,
        [
          id,
          params.userId,
          tokenHash,
          enforceSingle,
          deviceLabel,
          params.userAgent ? params.userAgent.slice(0, 500) : null,
          hashIpPrivacy(params.ipAddress || undefined),
          params.expiresAtSeconds,
        ]
      );

      return { sessionId: id, replacedPrevious };
    });
  }

  let replacedPrevious = false;
  const now = Date.now();
  if (enforceSingle) {
    for (const s of memSessions.values()) {
      if (s.userId === params.userId && s.revokedAt === null && s.enforceSingleSession) {
        s.revokedAt = now;
        s.revokeReason = 'REPLACED_BY_NEW_LOGIN';
        replacedPrevious = true;
      }
    }
  }

  memSessions.set(tokenHash, {
    id,
    userId: params.userId,
    tokenHash,
    enforceSingleSession: enforceSingle,
    deviceLabel,
    userAgent: params.userAgent ? params.userAgent.slice(0, 500) : null,
    createdAt: now,
    lastActivityAt: now,
    expiresAt: params.expiresAtSeconds * 1000,
    revokedAt: null,
    revokeReason: null,
  });

  return { sessionId: id, replacedPrevious };
}

export async function validateDatabaseSession(params: {
  userId: string;
  rawSessionId?: string;
}): Promise<{ valid: boolean; reason?: SessionRevokeReason | 'EXPIRED' | 'NOT_FOUND' }> {
  if (!params.rawSessionId) {
    // Legacy token without sessionId: allow only if DB session schema isn't active yet
    if (shouldUsePostgresStore()) {
      const schemaReady = await isSingleSessionMfaSchemaReady();
      if (!schemaReady) return { valid: true };
    }
    return { valid: false, reason: 'NOT_FOUND' };
  }

  const tokenHash = hashOpaqueToken(params.rawSessionId);

  if (shouldUsePostgresStore()) {
    const schemaReady = await isSingleSessionMfaSchemaReady();
    if (!schemaReady) {
      return { valid: true };
    }

    const rows = await query<{
      id: string;
      user_id: string;
      expires_at: string;
      revoked_at: string | null;
      revoke_reason: SessionRevokeReason | null;
      last_activity_at: string;
    }>(
      `SELECT id, user_id, expires_at, revoked_at, revoke_reason, last_activity_at
       FROM user_sessions
       WHERE session_token_hash = $1 AND user_id = $2
       LIMIT 1;`,
      [tokenHash, params.userId]
    );

    if (rows.length === 0) {
      return { valid: false, reason: 'NOT_FOUND' };
    }

    const row = rows[0];
    if (row.revoked_at) {
      return { valid: false, reason: row.revoke_reason || 'ADMIN_REVOKED' };
    }

    if (new Date(row.expires_at).getTime() <= Date.now()) {
      return { valid: false, reason: 'EXPIRED' };
    }

    // Throttled last_activity_at touch (every 60s) to keep write load low
    const lastAct = new Date(row.last_activity_at).getTime();
    if (Date.now() - lastAct > 60_000) {
      query(
        `UPDATE user_sessions
         SET last_activity_at = NOW()
         WHERE id = $1 AND last_activity_at < NOW() - INTERVAL '60 seconds';`,
        [row.id]
      ).catch(() => {});
    }

    return { valid: true };
  }

  const mem = memSessions.get(tokenHash);
  if (!mem || mem.userId !== params.userId) {
    return { valid: false, reason: 'NOT_FOUND' };
  }
  if (mem.revokedAt !== null) {
    return { valid: false, reason: mem.revokeReason || 'ADMIN_REVOKED' };
  }
  if (mem.expiresAt <= Date.now()) {
    return { valid: false, reason: 'EXPIRED' };
  }
  mem.lastActivityAt = Date.now();
  return { valid: true };
}

export async function revokeDatabaseSessionByToken(
  rawSessionId: string,
  reason: SessionRevokeReason = 'LOGOUT'
): Promise<void> {
  const tokenHash = hashOpaqueToken(rawSessionId);

  if (shouldUsePostgresStore()) {
    const schemaReady = await isSingleSessionMfaSchemaReady();
    if (!schemaReady) return;
    await query(
      `UPDATE user_sessions
       SET revoked_at = NOW(), revoke_reason = $2
       WHERE session_token_hash = $1 AND revoked_at IS NULL;`,
      [tokenHash, reason]
    );
    return;
  }

  const mem = memSessions.get(tokenHash);
  if (mem && mem.revokedAt === null) {
    mem.revokedAt = Date.now();
    mem.revokeReason = reason;
  }
}

export async function revokeAllUserSessions(
  userId: string,
  reason: SessionRevokeReason
): Promise<number> {
  if (shouldUsePostgresStore()) {
    const schemaReady = await isSingleSessionMfaSchemaReady();
    if (!schemaReady) return 0;

    return await withTransaction(async (client) => {
      const res = await client.query(
        `UPDATE user_sessions
         SET revoked_at = NOW(), revoke_reason = $2
         WHERE user_id = $1 AND revoked_at IS NULL
         RETURNING id;`,
        [userId, reason]
      );
      await client.query(
        `UPDATE users
         SET session_version = COALESCE(session_version, 1) + 1,
             updated_at = NOW()
         WHERE id = $1;`,
        [userId]
      );
      return res.rows.length;
    });
  }

  let count = 0;
  const now = Date.now();
  for (const s of memSessions.values()) {
    if (s.userId === userId && s.revokedAt === null) {
      s.revokedAt = now;
      s.revokeReason = reason;
      count++;
    }
  }
  return count;
}

// -----------------------------------------------------------------------------
// MFA Status, Challenges, Enrollment & Verification
// -----------------------------------------------------------------------------

export async function getUserMfaStatus(userId: string): Promise<{
  schemaReady: boolean;
  isEnabled: boolean;
  enrolledAt: string | null;
  lastVerifiedAt: string | null;
}> {
  if (shouldUsePostgresStore()) {
    const schemaReady = await isSingleSessionMfaSchemaReady();
    if (!schemaReady) {
      return { schemaReady: false, isEnabled: false, enrolledAt: null, lastVerifiedAt: null };
    }

    const rows = await query<{
      is_enabled: boolean;
      enrolled_at: string | null;
      last_verified_at: string | null;
    }>(
      `SELECT is_enabled, enrolled_at, last_verified_at
       FROM user_mfa
       WHERE user_id = $1
       LIMIT 1;`,
      [userId]
    );
    const row = rows[0];
    return {
      schemaReady: true,
      isEnabled: Boolean(row?.is_enabled),
      enrolledAt: row?.enrolled_at || null,
      lastVerifiedAt: row?.last_verified_at || null,
    };
  }

  const m = memMfa.get(userId);
  return {
    schemaReady: true,
    isEnabled: Boolean(m?.isEnabled),
    enrolledAt: m?.enrolledAt || null,
    lastVerifiedAt: m?.lastVerifiedAt || null,
  };
}

export async function createMfaChallenge(params: {
  userId: string;
  purpose: MfaChallengePurpose;
  ttlSeconds?: number;
}): Promise<{ challengeId: string; rawToken: string }> {
  const challengeId = `mfac_${crypto.randomBytes(12).toString('hex')}`;
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashOpaqueToken(rawToken);
  const ttlSeconds = params.ttlSeconds ?? 300;
  const expiresAtMs = Date.now() + ttlSeconds * 1000;

  if (shouldUsePostgresStore()) {
    await query(
      `INSERT INTO mfa_challenges (
         id, user_id, challenge_token_hash, purpose, expires_at
       ) VALUES ($1, $2, $3, $4, to_timestamp($5));`,
      [challengeId, params.userId, tokenHash, params.purpose, expiresAtMs / 1000]
    );
    return { challengeId, rawToken };
  }

  memChallenges.set(tokenHash, {
    id: challengeId,
    userId: params.userId,
    tokenHash,
    purpose: params.purpose,
    failedAttempts: 0,
    maxAttempts: 5,
    expiresAt: expiresAtMs,
    consumedAt: null,
  });
  return { challengeId, rawToken };
}

export async function getActiveMfaChallenge(rawToken: string): Promise<{
  id: string;
  userId: string;
  purpose: MfaChallengePurpose;
} | null> {
  const tokenHash = hashOpaqueToken(rawToken);

  if (shouldUsePostgresStore()) {
    const schemaReady = await isSingleSessionMfaSchemaReady();
    if (!schemaReady) return null;

    const rows = await query<{
      id: string;
      user_id: string;
      purpose: MfaChallengePurpose;
      failed_attempts: number;
      max_attempts: number;
      expires_at: string;
      consumed_at: string | null;
    }>(
      `SELECT id, user_id, purpose, failed_attempts, max_attempts, expires_at, consumed_at
       FROM mfa_challenges
       WHERE challenge_token_hash = $1
       LIMIT 1;`,
      [tokenHash]
    );
    const row = rows[0];
    if (
      !row ||
      row.consumed_at !== null ||
      row.failed_attempts >= row.max_attempts ||
      new Date(row.expires_at).getTime() <= Date.now()
    ) {
      return null;
    }
    return { id: row.id, userId: row.user_id, purpose: row.purpose };
  }

  const ch = memChallenges.get(tokenHash);
  if (
    !ch ||
    ch.consumedAt !== null ||
    ch.failedAttempts >= ch.maxAttempts ||
    ch.expiresAt <= Date.now()
  ) {
    return null;
  }
  return { id: ch.id, userId: ch.userId, purpose: ch.purpose };
}

export async function prepareMfaEnrollment(params: {
  userId: string;
  email: string;
}): Promise<{ otpAuthUri: string; manualKey: string }> {
  const plainSecret = generateTotpSecret();
  const encrypted = encryptTotpSecret(plainSecret);

  if (shouldUsePostgresStore()) {
    const existing = await query<{ is_enabled: boolean }>(
      `SELECT is_enabled FROM user_mfa WHERE user_id = $1 LIMIT 1;`,
      [params.userId]
    );
    if (existing[0]?.is_enabled) {
      throw new Error('MFA is already enabled for this account.');
    }

    await query(
      `INSERT INTO user_mfa (user_id, totp_secret_encrypted, is_enabled, updated_at)
       VALUES ($1, $2, FALSE, NOW())
       ON CONFLICT (user_id) DO UPDATE SET
         totp_secret_encrypted = EXCLUDED.totp_secret_encrypted,
         is_enabled = FALSE,
         updated_at = NOW()
       WHERE user_mfa.is_enabled = FALSE;`,
      [params.userId, encrypted]
    );
  } else {
    const existing = memMfa.get(params.userId);
    if (existing?.isEnabled) {
      throw new Error('MFA is already enabled for this account.');
    }
    memMfa.set(params.userId, {
      userId: params.userId,
      totpSecretEncrypted: encrypted,
      isEnabled: false,
      enrolledAt: null,
      lastVerifiedAt: null,
      lastUsedStep: null,
    });
  }

  return {
    otpAuthUri: buildOtpAuthUri({ accountName: params.email, secret: plainSecret }),
    manualKey: plainSecret,
  };
}

export async function confirmMfaEnrollmentAndEnable(params: {
  rawChallengeToken: string;
  otpCode: string;
}): Promise<{
  success: boolean;
  userId?: string;
  recoveryCodes?: string[];
  error?: string;
}> {
  const tokenHash = hashOpaqueToken(params.rawChallengeToken);

  if (shouldUsePostgresStore()) {
    return await withTransaction(async (client) => {
      const chRes = await client.query<{
        id: string;
        user_id: string;
        purpose: MfaChallengePurpose;
        failed_attempts: number;
        max_attempts: number;
        expires_at: string;
        consumed_at: string | null;
      }>(
        `SELECT id, user_id, purpose, failed_attempts, max_attempts, expires_at, consumed_at
         FROM mfa_challenges
         WHERE challenge_token_hash = $1
         LIMIT 1
         FOR UPDATE;`,
        [tokenHash]
      );
      const ch = chRes.rows[0];
      if (
        !ch ||
        ch.purpose !== 'LOGIN_ENROLL' ||
        ch.consumed_at !== null ||
        ch.failed_attempts >= ch.max_attempts ||
        new Date(ch.expires_at).getTime() <= Date.now()
      ) {
        return { success: false, error: 'MFA setup session expired. Please sign in again.' };
      }

      const mfaRes = await client.query<{
        totp_secret_encrypted: string;
        is_enabled: boolean;
        last_used_step: string | number | null;
      }>(
        `SELECT totp_secret_encrypted, is_enabled, last_used_step
         FROM user_mfa
         WHERE user_id = $1
         LIMIT 1
         FOR UPDATE;`,
        [ch.user_id]
      );
      const mfa = mfaRes.rows[0];
      if (!mfa || mfa.is_enabled) {
        return { success: false, error: 'MFA setup is not active or already enabled.' };
      }

      const plainSecret = decryptTotpSecret(mfa.totp_secret_encrypted);
      const lastStep = mfa.last_used_step !== null ? Number(mfa.last_used_step) : null;
      const check = verifyTotpCode(plainSecret, params.otpCode, { lastUsedStep: lastStep });

      if (!check.valid || typeof check.step !== 'number') {
        await client.query(
          `UPDATE mfa_challenges
           SET failed_attempts = failed_attempts + 1
           WHERE id = $1;`,
          [ch.id]
        );
        return {
          success: false,
          error: check.replayed
            ? 'This authenticator code was already used. Wait for the next 30-second code.'
            : 'Invalid 6-digit authenticator code. Please check your app and try again.',
        };
      }

      await client.query(
        `UPDATE user_mfa
         SET is_enabled = TRUE,
             enrolled_at = NOW(),
             last_verified_at = NOW(),
             last_used_step = $2,
             updated_at = NOW()
         WHERE user_id = $1;`,
        [ch.user_id, check.step]
      );

      await client.query(
        `UPDATE mfa_challenges SET consumed_at = NOW() WHERE id = $1;`,
        [ch.id]
      );

      const recoveryCodes = generateRecoveryCodes(8);
      await client.query(`DELETE FROM user_mfa_recovery_codes WHERE user_id = $1;`, [ch.user_id]);
      for (const code of recoveryCodes) {
        const recId = `rc_${crypto.randomBytes(10).toString('hex')}`;
        const codeHash = hashRecoveryCode(ch.user_id, code);
        await client.query(
          `INSERT INTO user_mfa_recovery_codes (id, user_id, code_hash)
           VALUES ($1, $2, $3);`,
          [recId, ch.user_id, codeHash]
        );
      }

      return { success: true, userId: ch.user_id, recoveryCodes };
    });
  }

  const ch = memChallenges.get(tokenHash);
  if (
    !ch ||
    ch.purpose !== 'LOGIN_ENROLL' ||
    ch.consumedAt !== null ||
    ch.failedAttempts >= ch.maxAttempts ||
    ch.expiresAt <= Date.now()
  ) {
    return { success: false, error: 'MFA setup session expired. Please sign in again.' };
  }

  const mfa = memMfa.get(ch.userId);
  if (!mfa || mfa.isEnabled) {
    return { success: false, error: 'MFA setup is not active or already enabled.' };
  }

  const plainSecret = decryptTotpSecret(mfa.totpSecretEncrypted);
  const check = verifyTotpCode(plainSecret, params.otpCode, { lastUsedStep: mfa.lastUsedStep });
  if (!check.valid || typeof check.step !== 'number') {
    ch.failedAttempts += 1;
    return {
      success: false,
      error: check.replayed
        ? 'This authenticator code was already used. Wait for the next 30-second code.'
        : 'Invalid 6-digit authenticator code. Please check your app and try again.',
    };
  }

  const nowIso = new Date().toISOString();
  mfa.isEnabled = true;
  mfa.enrolledAt = nowIso;
  mfa.lastVerifiedAt = nowIso;
  mfa.lastUsedStep = check.step;
  ch.consumedAt = Date.now();

  const recoveryCodes = generateRecoveryCodes(8);
  memRecoveryCodes.set(
    ch.userId,
    recoveryCodes.map((code) => ({
      id: `rc_${crypto.randomBytes(10).toString('hex')}`,
      userId: ch.userId,
      codeHash: hashRecoveryCode(ch.userId, code),
      usedAt: null,
    }))
  );

  return { success: true, userId: ch.userId, recoveryCodes };
}

export async function verifyMfaLoginOtp(params: {
  rawChallengeToken: string;
  otpCode: string;
}): Promise<{
  success: boolean;
  userId?: string;
  locked?: boolean;
  replayed?: boolean;
  error?: string;
}> {
  const tokenHash = hashOpaqueToken(params.rawChallengeToken);

  if (shouldUsePostgresStore()) {
    return await withTransaction(async (client) => {
      const chRes = await client.query<{
        id: string;
        user_id: string;
        purpose: MfaChallengePurpose;
        failed_attempts: number;
        max_attempts: number;
        expires_at: string;
        consumed_at: string | null;
      }>(
        `SELECT id, user_id, purpose, failed_attempts, max_attempts, expires_at, consumed_at
         FROM mfa_challenges
         WHERE challenge_token_hash = $1
         LIMIT 1
         FOR UPDATE;`,
        [tokenHash]
      );
      const ch = chRes.rows[0];
      if (
        !ch ||
        ch.purpose !== 'LOGIN_VERIFY' ||
        ch.consumed_at !== null ||
        ch.failed_attempts >= ch.max_attempts ||
        new Date(ch.expires_at).getTime() <= Date.now()
      ) {
        return {
          success: false,
          locked: Boolean(ch && ch.failed_attempts >= ch.max_attempts),
          error: 'Verification challenge expired or locked. Please sign in again.',
        };
      }

      const mfaRes = await client.query<{
        totp_secret_encrypted: string;
        is_enabled: boolean;
        last_used_step: string | number | null;
      }>(
        `SELECT totp_secret_encrypted, is_enabled, last_used_step
         FROM user_mfa
         WHERE user_id = $1
         LIMIT 1
         FOR UPDATE;`,
        [ch.user_id]
      );
      const mfa = mfaRes.rows[0];
      if (!mfa || !mfa.is_enabled) {
        return { success: false, error: 'MFA is not enabled for this account.' };
      }

      const plainSecret = decryptTotpSecret(mfa.totp_secret_encrypted);
      const lastStep = mfa.last_used_step !== null ? Number(mfa.last_used_step) : null;
      const check = verifyTotpCode(plainSecret, params.otpCode, { lastUsedStep: lastStep });

      if (!check.valid || typeof check.step !== 'number') {
        const upd = await client.query<{ failed_attempts: number }>(
          `UPDATE mfa_challenges
           SET failed_attempts = failed_attempts + 1
           WHERE id = $1
           RETURNING failed_attempts;`,
          [ch.id]
        );
        const attempts = Number(upd.rows[0]?.failed_attempts ?? ch.failed_attempts + 1);
        const locked = attempts >= ch.max_attempts;
        return {
          success: false,
          locked,
          replayed: check.replayed,
          error: locked
            ? 'Too many incorrect authenticator attempts. Please sign in again.'
            : check.replayed
            ? 'This authenticator code was already used. Wait for the next 30-second code.'
            : 'Invalid authenticator code. Please try again.',
        };
      }

      await client.query(
        `UPDATE user_mfa
         SET last_used_step = $2,
             last_verified_at = NOW(),
             updated_at = NOW()
         WHERE user_id = $1;`,
        [ch.user_id, check.step]
      );

      await client.query(
        `UPDATE mfa_challenges SET consumed_at = NOW() WHERE id = $1;`,
        [ch.id]
      );

      return { success: true, userId: ch.user_id };
    });
  }

  const ch = memChallenges.get(tokenHash);
  if (
    !ch ||
    ch.purpose !== 'LOGIN_VERIFY' ||
    ch.consumedAt !== null ||
    ch.failedAttempts >= ch.maxAttempts ||
    ch.expiresAt <= Date.now()
  ) {
    return {
      success: false,
      locked: Boolean(ch && ch.failedAttempts >= ch.maxAttempts),
      error: 'Verification challenge expired or locked. Please sign in again.',
    };
  }

  const mfa = memMfa.get(ch.userId);
  if (!mfa || !mfa.isEnabled) {
    return { success: false, error: 'MFA is not enabled for this account.' };
  }

  const plainSecret = decryptTotpSecret(mfa.totpSecretEncrypted);
  const check = verifyTotpCode(plainSecret, params.otpCode, { lastUsedStep: mfa.lastUsedStep });
  if (!check.valid || typeof check.step !== 'number') {
    ch.failedAttempts += 1;
    const locked = ch.failedAttempts >= ch.maxAttempts;
    return {
      success: false,
      locked,
      replayed: check.replayed,
      error: locked
        ? 'Too many incorrect authenticator attempts. Please sign in again.'
        : check.replayed
        ? 'This authenticator code was already used. Wait for the next 30-second code.'
        : 'Invalid authenticator code. Please try again.',
    };
  }

  mfa.lastUsedStep = check.step;
  mfa.lastVerifiedAt = new Date().toISOString();
  ch.consumedAt = Date.now();
  return { success: true, userId: ch.userId };
}

export async function verifyMfaRecoveryCode(params: {
  rawChallengeToken: string;
  recoveryCode: string;
}): Promise<{
  success: boolean;
  userId?: string;
  remainingCodes?: number;
  locked?: boolean;
  error?: string;
}> {
  const tokenHash = hashOpaqueToken(params.rawChallengeToken);

  if (shouldUsePostgresStore()) {
    return await withTransaction(async (client) => {
      const chRes = await client.query<{
        id: string;
        user_id: string;
        purpose: MfaChallengePurpose;
        failed_attempts: number;
        max_attempts: number;
        expires_at: string;
        consumed_at: string | null;
      }>(
        `SELECT id, user_id, purpose, failed_attempts, max_attempts, expires_at, consumed_at
         FROM mfa_challenges
         WHERE challenge_token_hash = $1
         LIMIT 1
         FOR UPDATE;`,
        [tokenHash]
      );
      const ch = chRes.rows[0];
      if (
        !ch ||
        ch.purpose !== 'LOGIN_VERIFY' ||
        ch.consumed_at !== null ||
        ch.failed_attempts >= ch.max_attempts ||
        new Date(ch.expires_at).getTime() <= Date.now()
      ) {
        return {
          success: false,
          locked: Boolean(ch && ch.failed_attempts >= ch.max_attempts),
          error: 'Verification challenge expired or locked. Please sign in again.',
        };
      }

      const codeHash = hashRecoveryCode(ch.user_id, params.recoveryCode);
      const codeRes = await client.query<{ id: string }>(
        `SELECT id
         FROM user_mfa_recovery_codes
         WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL
         LIMIT 1
         FOR UPDATE;`,
        [ch.user_id, codeHash]
      );

      if (codeRes.rows.length === 0) {
        const upd = await client.query<{ failed_attempts: number }>(
          `UPDATE mfa_challenges
           SET failed_attempts = failed_attempts + 1
           WHERE id = $1
           RETURNING failed_attempts;`,
          [ch.id]
        );
        const attempts = Number(upd.rows[0]?.failed_attempts ?? ch.failed_attempts + 1);
        const locked = attempts >= ch.max_attempts;
        return {
          success: false,
          locked,
          error: locked
            ? 'Too many incorrect recovery code attempts. Please sign in again.'
            : 'Invalid or already used recovery code.',
        };
      }

      await client.query(
        `UPDATE user_mfa_recovery_codes SET used_at = NOW() WHERE id = $1;`,
        [codeRes.rows[0].id]
      );
      await client.query(
        `UPDATE user_mfa SET last_verified_at = NOW(), updated_at = NOW() WHERE user_id = $1;`,
        [ch.user_id]
      );
      await client.query(
        `UPDATE mfa_challenges SET consumed_at = NOW() WHERE id = $1;`,
        [ch.id]
      );

      const remRes = await client.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt
         FROM user_mfa_recovery_codes
         WHERE user_id = $1 AND used_at IS NULL;`,
        [ch.user_id]
      );
      return {
        success: true,
        userId: ch.user_id,
        remainingCodes: Number(remRes.rows[0]?.cnt ?? 0),
      };
    });
  }

  const ch = memChallenges.get(tokenHash);
  if (
    !ch ||
    ch.purpose !== 'LOGIN_VERIFY' ||
    ch.consumedAt !== null ||
    ch.failedAttempts >= ch.maxAttempts ||
    ch.expiresAt <= Date.now()
  ) {
    return {
      success: false,
      locked: Boolean(ch && ch.failedAttempts >= ch.maxAttempts),
      error: 'Verification challenge expired or locked. Please sign in again.',
    };
  }

  const codeHash = hashRecoveryCode(ch.userId, params.recoveryCode);
  const list = memRecoveryCodes.get(ch.userId) || [];
  const match = list.find((item) => item.usedAt === null && item.codeHash === codeHash);
  if (!match) {
    ch.failedAttempts += 1;
    const locked = ch.failedAttempts >= ch.maxAttempts;
    return {
      success: false,
      locked,
      error: locked
        ? 'Too many incorrect recovery code attempts. Please sign in again.'
        : 'Invalid or already used recovery code.',
    };
  }

  match.usedAt = new Date().toISOString();
  const mfa = memMfa.get(ch.userId);
  if (mfa) mfa.lastVerifiedAt = new Date().toISOString();
  ch.consumedAt = Date.now();
  return {
    success: true,
    userId: ch.userId,
    remainingCodes: list.filter((i) => i.usedAt === null).length,
  };
}

// -----------------------------------------------------------------------------
// Admin Security Inspection & Controls (Never exposes secrets/OTPs/codes)
// -----------------------------------------------------------------------------

export async function getAdminStudentSecuritySummary(
  studentId: string
): Promise<StudentSecuritySummary> {
  if (shouldUsePostgresStore()) {
    const schemaReady = await isSingleSessionMfaSchemaReady();
    if (!schemaReady) {
      return {
        schemaReady: false,
        activeSession: null,
        mfa: {
          isEnabled: false,
          enrolledAt: null,
          lastVerifiedAt: null,
          activeRecoveryCodesCount: 0,
        },
      };
    }

    const [sessRows, mfaRows, recRows] = await Promise.all([
      query<{
        id: string;
        user_id: string;
        device_label: string | null;
        created_at: string;
        last_activity_at: string;
        expires_at: string;
      }>(
        `SELECT id, user_id, device_label, created_at, last_activity_at, expires_at
         FROM user_sessions
         WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > NOW()
         ORDER BY created_at DESC
         LIMIT 1;`,
        [studentId]
      ),
      query<{
        is_enabled: boolean;
        enrolled_at: string | null;
        last_verified_at: string | null;
      }>(
        `SELECT is_enabled, enrolled_at, last_verified_at
         FROM user_mfa
         WHERE user_id = $1
         LIMIT 1;`,
        [studentId]
      ),
      query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt
         FROM user_mfa_recovery_codes
         WHERE user_id = $1 AND used_at IS NULL;`,
        [studentId]
      ),
    ]);

    const s = sessRows[0];
    const m = mfaRows[0];

    return {
      schemaReady: true,
      activeSession: s
        ? {
            id: s.id,
            userId: s.user_id,
            deviceLabel: s.device_label,
            createdAt: s.created_at,
            lastActivityAt: s.last_activity_at,
            expiresAt: s.expires_at,
          }
        : null,
      mfa: {
        isEnabled: Boolean(m?.is_enabled),
        enrolledAt: m?.enrolled_at || null,
        lastVerifiedAt: m?.last_verified_at || null,
        activeRecoveryCodesCount: Number(recRows[0]?.cnt ?? 0),
      },
    };
  }

  let active: ActiveSessionRecord | null = null;
  for (const s of memSessions.values()) {
    if (s.userId === studentId && s.revokedAt === null && s.expiresAt > Date.now()) {
      active = {
        id: s.id,
        userId: s.userId,
        deviceLabel: s.deviceLabel,
        createdAt: new Date(s.createdAt).toISOString(),
        lastActivityAt: new Date(s.lastActivityAt).toISOString(),
        expiresAt: new Date(s.expiresAt).toISOString(),
      };
    }
  }
  const m = memMfa.get(studentId);
  const codes = memRecoveryCodes.get(studentId) || [];
  return {
    schemaReady: true,
    activeSession: active,
    mfa: {
      isEnabled: Boolean(m?.isEnabled),
      enrolledAt: m?.enrolledAt || null,
      lastVerifiedAt: m?.lastVerifiedAt || null,
      activeRecoveryCodesCount: codes.filter((c) => c.usedAt === null).length,
    },
  };
}

export async function adminResetStudentMfa(userId: string): Promise<void> {
  if (shouldUsePostgresStore()) {
    const schemaReady = await isSingleSessionMfaSchemaReady();
    if (!schemaReady) return;

    await withTransaction(async (client) => {
      await client.query(`DELETE FROM user_mfa_recovery_codes WHERE user_id = $1;`, [userId]);
      await client.query(`DELETE FROM user_mfa WHERE user_id = $1;`, [userId]);
      await client.query(
        `UPDATE mfa_challenges SET consumed_at = NOW() WHERE user_id = $1 AND consumed_at IS NULL;`,
        [userId]
      );
      await client.query(
        `UPDATE user_sessions
         SET revoked_at = NOW(), revoke_reason = 'MFA_CHANGED'
         WHERE user_id = $1 AND revoked_at IS NULL;`,
        [userId]
      );
      await client.query(
        `UPDATE users
         SET session_version = COALESCE(session_version, 1) + 1,
             updated_at = NOW()
         WHERE id = $1;`,
        [userId]
      );
    });
    return;
  }

  memMfa.delete(userId);
  memRecoveryCodes.delete(userId);
  const now = Date.now();
  for (const s of memSessions.values()) {
    if (s.userId === userId && s.revokedAt === null) {
      s.revokedAt = now;
      s.revokeReason = 'MFA_CHANGED';
    }
  }
}

// -----------------------------------------------------------------------------
// Dual MFA Policy Settings & Email OTP Verification
// -----------------------------------------------------------------------------

export type MfaMethodSelectionMode = 'STUDENT_CHOICE' | 'TOTP_ONLY' | 'EMAIL_OTP_ONLY';
export type MfaVerificationMethod = 'totp' | 'email_otp';

export interface MfaPolicySettings {
  schemaReady: boolean;
  mandatoryForStudents: boolean;
  allowTotp: boolean;
  allowEmailOtp: boolean;
  selectionMode: MfaMethodSelectionMode;
  updatedAt: string | null;
}

interface MemEmailOtp {
  id: string;
  challengeId: string;
  userId: string;
  otpHash: string;
  failedAttempts: number;
  maxAttempts: number;
  expiresAt: number;
  resendAvailableAt: number;
  consumedAt: number | null;
}

let cachedDualSchemaCheck: { ready: boolean; checkedAt: number } | null = null;
let memMfaPolicy: MfaPolicySettings = {
  schemaReady: true,
  mandatoryForStudents: false,
  allowTotp: true,
  allowEmailOtp: false,
  selectionMode: 'STUDENT_CHOICE',
  updatedAt: null,
};
const memEmailOtps: MemEmailOtp[] = [];

export async function isDualMfaSchemaReady(): Promise<boolean> {
  if (!shouldUsePostgresStore()) return false;
  const now = Date.now();
  if (cachedDualSchemaCheck && now - cachedDualSchemaCheck.checkedAt < 60_000) {
    return cachedDualSchemaCheck.ready;
  }
  try {
    const rows = await query<{
      policy_tbl: string | null;
      email_otp_tbl: string | null;
    }>(
      `SELECT
         to_regclass('public.mfa_policy_settings') AS policy_tbl,
         to_regclass('public.mfa_email_otps') AS email_otp_tbl;`
    );
    const ready = Boolean(rows[0]?.policy_tbl && rows[0]?.email_otp_tbl);
    cachedDualSchemaCheck = { ready, checkedAt: now };
    return ready;
  } catch {
    return false;
  }
}

export async function getMfaPolicySettings(): Promise<MfaPolicySettings> {
  if (shouldUsePostgresStore()) {
    const ready = await isDualMfaSchemaReady();
    if (!ready) {
      return {
        schemaReady: false,
        mandatoryForStudents: process.env.REQUIRE_MANDATORY_MFA === 'true',
        allowTotp: true,
        allowEmailOtp: false,
        selectionMode: 'TOTP_ONLY',
        updatedAt: null,
      };
    }

    const rows = await query<{
      mandatory_for_students: boolean;
      allow_totp: boolean;
      allow_email_otp: boolean;
      selection_mode: MfaMethodSelectionMode;
      updated_at: string | null;
    }>(
      `SELECT mandatory_for_students, allow_totp, allow_email_otp, selection_mode, updated_at
       FROM mfa_policy_settings
       WHERE id = TRUE
       LIMIT 1;`
    );
    const row = rows[0];
    if (!row) {
      return {
        schemaReady: true,
        mandatoryForStudents: process.env.REQUIRE_MANDATORY_MFA === 'true',
        allowTotp: true,
        allowEmailOtp: false,
        selectionMode: 'STUDENT_CHOICE',
        updatedAt: null,
      };
    }
    return {
      schemaReady: true,
      mandatoryForStudents: Boolean(row.mandatory_for_students),
      allowTotp: Boolean(row.allow_totp),
      allowEmailOtp: Boolean(row.allow_email_otp),
      selectionMode: row.selection_mode,
      updatedAt: row.updated_at,
    };
  }

  return {
    ...memMfaPolicy,
    mandatoryForStudents:
      memMfaPolicy.mandatoryForStudents || process.env.REQUIRE_MANDATORY_MFA === 'true',
  };
}

export function validateMfaPolicyInput(input: {
  mandatoryForStudents: boolean;
  allowTotp: boolean;
  allowEmailOtp: boolean;
  selectionMode: MfaMethodSelectionMode;
}): string | null {
  if (input.mandatoryForStudents && !input.allowTotp && !input.allowEmailOtp) {
    return 'At least one MFA method (Authenticator App or Email OTP) must be enabled when mandatory student MFA is active.';
  }
  if (input.selectionMode === 'TOTP_ONLY' && !input.allowTotp) {
    return 'Cannot require Authenticator App only while Authenticator App MFA is disabled.';
  }
  if (input.selectionMode === 'EMAIL_OTP_ONLY' && !input.allowEmailOtp) {
    return 'Cannot require Email OTP only while Email OTP MFA is disabled.';
  }
  return null;
}

export async function updateMfaPolicySettings(
  input: {
    mandatoryForStudents: boolean;
    allowTotp: boolean;
    allowEmailOtp: boolean;
    selectionMode: MfaMethodSelectionMode;
  },
  adminUserId: string
): Promise<{ success: boolean; error?: string; settings?: MfaPolicySettings }> {
  const validationError = validateMfaPolicyInput(input);
  if (validationError) {
    return { success: false, error: validationError };
  }

  if (shouldUsePostgresStore()) {
    const ready = await isDualMfaSchemaReady();
    if (!ready) {
      return {
        success: false,
        error: 'Pending migration: apply 20261226000001_dual_mfa_settings_and_email_otp.sql first.',
      };
    }

    const rows = await query<{
      mandatory_for_students: boolean;
      allow_totp: boolean;
      allow_email_otp: boolean;
      selection_mode: MfaMethodSelectionMode;
      updated_at: string;
    }>(
      `INSERT INTO mfa_policy_settings (
         id, mandatory_for_students, allow_totp, allow_email_otp, selection_mode, updated_by, updated_at
       ) VALUES (TRUE, $1, $2, $3, $4, $5, NOW())
       ON CONFLICT (id) DO UPDATE SET
         mandatory_for_students = EXCLUDED.mandatory_for_students,
         allow_totp = EXCLUDED.allow_totp,
         allow_email_otp = EXCLUDED.allow_email_otp,
         selection_mode = EXCLUDED.selection_mode,
         updated_by = EXCLUDED.updated_by,
         updated_at = NOW()
       RETURNING mandatory_for_students, allow_totp, allow_email_otp, selection_mode, updated_at;`,
      [
        input.mandatoryForStudents,
        input.allowTotp,
        input.allowEmailOtp,
        input.selectionMode,
        adminUserId,
      ]
    );
    const row = rows[0];
    return {
      success: true,
      settings: {
        schemaReady: true,
        mandatoryForStudents: Boolean(row.mandatory_for_students),
        allowTotp: Boolean(row.allow_totp),
        allowEmailOtp: Boolean(row.allow_email_otp),
        selectionMode: row.selection_mode,
        updatedAt: row.updated_at,
      },
    };
  }

  memMfaPolicy = {
    schemaReady: true,
    mandatoryForStudents: input.mandatoryForStudents,
    allowTotp: input.allowTotp,
    allowEmailOtp: input.allowEmailOtp,
    selectionMode: input.selectionMode,
    updatedAt: new Date().toISOString(),
  };
  return { success: true, settings: memMfaPolicy };
}

export function resolveStudentMfaPolicyMethods(
  policy: MfaPolicySettings,
  isTotpEnrolled: boolean
): {
  mfaRequired: boolean;
  methods: MfaVerificationMethod[];
  misconfigured: boolean;
} {
  if (!policy.mandatoryForStudents && !isTotpEnrolled) {
    return { mfaRequired: false, methods: [], misconfigured: false };
  }

  let methods: MfaVerificationMethod[] = [];
  if (policy.selectionMode === 'TOTP_ONLY') {
    if (policy.allowTotp) methods = ['totp'];
  } else if (policy.selectionMode === 'EMAIL_OTP_ONLY') {
    if (policy.allowEmailOtp) methods = ['email_otp'];
  } else {
    if (policy.allowTotp) methods.push('totp');
    if (policy.allowEmailOtp) methods.push('email_otp');
  }

  if (methods.length === 0) {
    return { mfaRequired: true, methods: [], misconfigured: true };
  }

  return { mfaRequired: true, methods, misconfigured: false };
}

export async function issueMfaEmailOtp(params: {
  rawChallengeToken: string;
  email: string;
  name: string;
  sendEmailFn?: (p: {
    toEmail: string;
    recipientName: string;
    otpCode: string;
  }) => Promise<SendMailResult>;
}): Promise<{
  success: boolean;
  cooldownSeconds?: number;
  smtpFailed?: boolean;
  error?: string;
}> {
  const tokenHash = hashOpaqueToken(params.rawChallengeToken);
  const otpId = `meo_${crypto.randomBytes(12).toString('hex')}`;
  const otpCode = generateOtpCode();
  const otpHash = hashOtpCode(otpId, otpCode);
  const sendFn = params.sendEmailFn ?? sendLoginMfaOtpEmail;

  if (shouldUsePostgresStore()) {
    const ready = await isDualMfaSchemaReady();
    if (!ready) {
      return { success: false, error: 'Email OTP verification is not yet enabled on this server.' };
    }

    const prep = await withTransaction(async (client) => {
      const chRes = await client.query<{
        id: string;
        user_id: string;
        failed_attempts: number;
        max_attempts: number;
        expires_at: string;
        consumed_at: string | null;
      }>(
        `SELECT id, user_id, failed_attempts, max_attempts, expires_at, consumed_at
         FROM mfa_challenges
         WHERE challenge_token_hash = $1
         LIMIT 1
         FOR UPDATE;`,
        [tokenHash]
      );
      const ch = chRes.rows[0];
      if (
        !ch ||
        ch.consumed_at !== null ||
        ch.failed_attempts >= ch.max_attempts ||
        new Date(ch.expires_at).getTime() <= Date.now()
      ) {
        return { ok: false as const, error: 'Your sign-in session expired. Please sign in again.' };
      }

      const coolRes = await client.query<{ resend_available_at: string }>(
        `SELECT resend_available_at
         FROM mfa_email_otps
         WHERE user_id = $1 AND consumed_at IS NULL AND resend_available_at > NOW()
         ORDER BY created_at DESC
         LIMIT 1;`,
        [ch.user_id]
      );
      if (coolRes.rows.length > 0) {
        const waitSec = Math.max(
          1,
          Math.ceil((new Date(coolRes.rows[0].resend_available_at).getTime() - Date.now()) / 1000)
        );
        return {
          ok: false as const,
          cooldownSeconds: waitSec,
          error: `Please wait ${waitSec} seconds before requesting another verification code.`,
        };
      }

      // Invalidate any previous outstanding Email OTPs for this user
      await client.query(
        `UPDATE mfa_email_otps
         SET consumed_at = NOW()
         WHERE user_id = $1 AND consumed_at IS NULL;`,
        [ch.user_id]
      );

      await client.query(
        `INSERT INTO mfa_email_otps (
           id, challenge_id, user_id, otp_hash, expires_at, resend_available_at
         ) VALUES (
           $1, $2, $3, $4, NOW() + INTERVAL '5 minutes', NOW() + INTERVAL '60 seconds'
         );`,
        [otpId, ch.id, ch.user_id, otpHash]
      );

      return { ok: true as const };
    });

    if (!prep.ok) {
      return {
        success: false,
        cooldownSeconds: prep.cooldownSeconds,
        error: prep.error,
      };
    }

    const mailRes = await sendFn({
      toEmail: params.email,
      recipientName: params.name,
      otpCode,
    });
    if (!mailRes.sent) {
      await query(`UPDATE mfa_email_otps SET consumed_at = NOW() WHERE id = $1;`, [otpId]).catch(
        () => {}
      );
      return {
        success: false,
        smtpFailed: true,
        error: 'Unable to deliver verification email right now. Please try again or use another method.',
      };
    }

    return { success: true };
  }

  const ch = memChallenges.get(tokenHash);
  if (
    !ch ||
    ch.consumedAt !== null ||
    ch.failedAttempts >= ch.maxAttempts ||
    ch.expiresAt <= Date.now()
  ) {
    return { success: false, error: 'Your sign-in session expired. Please sign in again.' };
  }
  const now = Date.now();
  const activeCooldown = memEmailOtps.find(
    (o) => o.userId === ch.userId && o.consumedAt === null && o.resendAvailableAt > now
  );
  if (activeCooldown) {
    const waitSec = Math.max(1, Math.ceil((activeCooldown.resendAvailableAt - now) / 1000));
    return {
      success: false,
      cooldownSeconds: waitSec,
      error: `Please wait ${waitSec} seconds before requesting another verification code.`,
    };
  }
  for (const o of memEmailOtps) {
    if (o.userId === ch.userId && o.consumedAt === null) o.consumedAt = now;
  }
  const rec: MemEmailOtp = {
    id: otpId,
    challengeId: ch.id,
    userId: ch.userId,
    otpHash,
    failedAttempts: 0,
    maxAttempts: 5,
    expiresAt: now + 5 * 60_000,
    resendAvailableAt: now + 60_000,
    consumedAt: null,
  };
  memEmailOtps.push(rec);

  const mailRes = await sendFn({
    toEmail: params.email,
    recipientName: params.name,
    otpCode,
  });
  if (!mailRes.sent) {
    rec.consumedAt = Date.now();
    return {
      success: false,
      smtpFailed: true,
      error: 'Unable to deliver verification email right now. Please try again or use another method.',
    };
  }
  return { success: true };
}

export async function verifyMfaEmailOtp(params: {
  rawChallengeToken: string;
  otpCode: string;
}): Promise<{
  success: boolean;
  userId?: string;
  locked?: boolean;
  error?: string;
}> {
  const normalized = params.otpCode.trim();
  if (!/^\d{6}$/.test(normalized)) {
    return { success: false, error: 'Please enter the 6-digit verification code.' };
  }

  const tokenHash = hashOpaqueToken(params.rawChallengeToken);

  if (shouldUsePostgresStore()) {
    return await withTransaction(async (client) => {
      const chRes = await client.query<{
        id: string;
        user_id: string;
        failed_attempts: number;
        max_attempts: number;
        expires_at: string;
        consumed_at: string | null;
      }>(
        `SELECT id, user_id, failed_attempts, max_attempts, expires_at, consumed_at
         FROM mfa_challenges
         WHERE challenge_token_hash = $1
         LIMIT 1
         FOR UPDATE;`,
        [tokenHash]
      );
      const ch = chRes.rows[0];
      if (
        !ch ||
        ch.consumed_at !== null ||
        ch.failed_attempts >= ch.max_attempts ||
        new Date(ch.expires_at).getTime() <= Date.now()
      ) {
        return {
          success: false,
          locked: Boolean(ch && ch.failed_attempts >= ch.max_attempts),
          error: 'Verification session expired or locked. Please sign in again.',
        };
      }

      const otpRes = await client.query<{
        id: string;
        otp_hash: string;
        failed_attempts: number;
        max_attempts: number;
        expires_at: string;
      }>(
        `SELECT id, otp_hash, failed_attempts, max_attempts, expires_at
         FROM mfa_email_otps
         WHERE challenge_id = $1 AND user_id = $2 AND consumed_at IS NULL
         ORDER BY created_at DESC
         LIMIT 1
         FOR UPDATE;`,
        [ch.id, ch.user_id]
      );
      const otpRow = otpRes.rows[0];
      if (!otpRow || new Date(otpRow.expires_at).getTime() <= Date.now()) {
        return {
          success: false,
          error: 'Verification code has expired. Please request a new code.',
        };
      }

      const expectedHash = hashOtpCode(otpRow.id, normalized);
      const a = Buffer.from(otpRow.otp_hash, 'utf8');
      const b = Buffer.from(expectedHash, 'utf8');
      const isMatch = a.length === b.length && crypto.timingSafeEqual(a, b);

      if (!isMatch) {
        const nextAttempts = Number(otpRow.failed_attempts) + 1;
        const locked = nextAttempts >= Number(otpRow.max_attempts);
        await client.query(
          `UPDATE mfa_email_otps
           SET failed_attempts = $2,
               consumed_at = CASE WHEN $3 THEN NOW() ELSE consumed_at END
           WHERE id = $1;`,
          [otpRow.id, nextAttempts, locked]
        );
        if (locked) {
          await client.query(
            `UPDATE mfa_challenges SET failed_attempts = max_attempts WHERE id = $1;`,
            [ch.id]
          );
        }
        return {
          success: false,
          locked,
          error: locked
            ? 'Too many incorrect verification attempts. Please sign in again.'
            : 'Invalid verification code. Please check your email and try again.',
        };
      }

      await client.query(`UPDATE mfa_email_otps SET consumed_at = NOW() WHERE id = $1;`, [
        otpRow.id,
      ]);
      await client.query(`UPDATE mfa_challenges SET consumed_at = NOW() WHERE id = $1;`, [ch.id]);

      return { success: true, userId: ch.user_id };
    });
  }

  const ch = memChallenges.get(tokenHash);
  if (
    !ch ||
    ch.consumedAt !== null ||
    ch.failedAttempts >= ch.maxAttempts ||
    ch.expiresAt <= Date.now()
  ) {
    return {
      success: false,
      locked: Boolean(ch && ch.failedAttempts >= ch.maxAttempts),
      error: 'Verification session expired or locked. Please sign in again.',
    };
  }
  const now = Date.now();
  const otpRow = memEmailOtps
    .slice()
    .reverse()
    .find((o) => o.challengeId === ch.id && o.userId === ch.userId && o.consumedAt === null);
  if (!otpRow || otpRow.expiresAt <= now) {
    return { success: false, error: 'Verification code has expired. Please request a new code.' };
  }

  const expectedHash = hashOtpCode(otpRow.id, normalized);
  const a = Buffer.from(otpRow.otpHash, 'utf8');
  const b = Buffer.from(expectedHash, 'utf8');
  const isMatch = a.length === b.length && crypto.timingSafeEqual(a, b);
  if (!isMatch) {
    otpRow.failedAttempts += 1;
    const locked = otpRow.failedAttempts >= otpRow.maxAttempts;
    if (locked) {
      otpRow.consumedAt = now;
      ch.failedAttempts = ch.maxAttempts;
    }
    return {
      success: false,
      locked,
      error: locked
        ? 'Too many incorrect verification attempts. Please sign in again.'
        : 'Invalid verification code. Please check your email and try again.',
    };
  }

  otpRow.consumedAt = now;
  ch.consumedAt = now;
  return { success: true, userId: ch.userId };
}
