import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { User, UserRole } from '../db/schema';
import { findUserById } from '../db';
import { generateToken, signPayload, verifySignedPayload } from './crypto';
import {
  createDatabaseSession,
  revokeDatabaseSessionByToken,
  validateDatabaseSession,
} from './session-mfa-store';

const SESSION_COOKIE_NAME = 'ysm_session';
const MFA_CHALLENGE_COOKIE_NAME = 'ysm_mfa_challenge';
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 days
const MFA_CHALLENGE_MAX_AGE_SECONDS = 60 * 5; // 5 minutes

/**
 * Resolves and strictly validates the session signing secret.
 * IN PRODUCTION:
 * - process.env.SESSION_SECRET is strictly mandatory.
 * - Must be at least 32 characters in length.
 * - Fails safely; never falls back to any static key.
 * IN DEVELOPMENT / TEST:
 * - Uses process.env.SESSION_SECRET if set.
 * - Otherwise defaults to an explicit local-only key marked non-production.
 */
export function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET?.trim();
  const isProduction = process.env.NODE_ENV === 'production';
  const isBuildPhase = process.env.NEXT_PHASE === 'phase-production-build';

  if (isProduction && !isBuildPhase) {
    if (!secret || secret.length < 32) {
      throw new Error(
        'SECURITY MISCONFIGURATION: SESSION_SECRET must be configured with at least 32 characters in production.'
      );
    }
    return secret;
  }

  // Non-production development, test & static build fallback:
  if (secret) {
    return secret;
  }

  return 'LOCAL_DEV_ONLY_SESSION_SECRET_DO_NOT_USE_IN_PRODUCTION_32CHARS!';
}

export interface SessionPayload {
  userId: string;
  email: string;
  role: UserRole;
  name: string;
  sessionVersion: number;
  sessionId?: string;
  exp: number;
}

export interface SessionStatusResult {
  session: { user: User; sessionId?: string } | null;
  revokeReason?: string;
}

/**
 * Creates a database-backed, HMAC-signed session cookie for authenticated users.
 * For student accounts, any prior active session is atomically revoked.
 */
export async function createSession(user: User): Promise<void> {
  const secret = getSessionSecret();
  const cookieStore = await cookies();
  const rawSessionId = generateToken(32);
  const exp = Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SECONDS;

  let userAgent: string | null = null;
  let ipAddress: string | null = null;
  try {
    const hdrs = await headers();
    userAgent = hdrs.get('user-agent');
    ipAddress =
      hdrs.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      hdrs.get('x-real-ip')?.trim() ||
      null;
  } catch {
    // headers() may not be available outside request context
  }

  await createDatabaseSession({
    userId: user.id,
    role: user.role,
    rawSessionId,
    userAgent,
    ipAddress,
    expiresAtSeconds: exp,
  });

  const payload: SessionPayload = {
    userId: user.id,
    email: user.email,
    role: user.role,
    name: user.name,
    sessionVersion: user.sessionVersion ?? 1,
    sessionId: rawSessionId,
    exp,
  };

  const token = signPayload(payload, secret);

  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: SESSION_MAX_AGE_SECONDS,
    path: '/',
  });
}

/**
 * Retrieves and validates the current user session, including DB-backed
 * single-active-session revocation status.
 */
export async function getSessionWithStatus(): Promise<SessionStatusResult> {
  let secret: string;
  try {
    secret = getSessionSecret();
  } catch {
    console.error('[AUTH FAILURE] Session verification aborted due to invalid session secret configuration.');
    return { session: null };
  }

  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return { session: null };

  const payload = verifySignedPayload<SessionPayload>(token, secret);
  if (!payload) return { session: null };

  if (payload.exp < Math.floor(Date.now() / 1000)) {
    return { session: null, revokeReason: 'EXPIRED' };
  }

  const user = await findUserById(payload.userId);
  if (!user || !user.isActive) return { session: null };

  const currentVersion = user.sessionVersion ?? 1;
  if (typeof payload.sessionVersion !== 'number' || payload.sessionVersion !== currentVersion) {
    return { session: null, revokeReason: 'PASSWORD_RESET' };
  }

  const dbCheck = await validateDatabaseSession({
    userId: payload.userId,
    rawSessionId: payload.sessionId,
  });
  if (!dbCheck.valid) {
    return { session: null, revokeReason: dbCheck.reason };
  }

  return { session: { user, sessionId: payload.sessionId } };
}

/**
 * Retrieves and validates the current user session.
 * Fails safely if secret is invalid in production.
 */
export async function getSession(): Promise<{ user: User } | null> {
  const res = await getSessionWithStatus();
  return res.session ? { user: res.session.user } : null;
}

/**
 * Destroys the current session cookie and revokes the server-side session record.
 */
export async function destroySession(): Promise<void> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (token) {
    try {
      const secret = getSessionSecret();
      const payload = verifySignedPayload<SessionPayload>(token, secret);
      if (payload?.sessionId) {
        await revokeDatabaseSessionByToken(payload.sessionId, 'LOGOUT');
      }
    } catch {
      // Proceed to clear cookie even if secret/DB check fails
    }
  }
  cookieStore.delete(SESSION_COOKIE_NAME);
  cookieStore.delete(MFA_CHALLENGE_COOKIE_NAME);
}

export async function setMfaChallengeCookie(rawToken: string): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(MFA_CHALLENGE_COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: MFA_CHALLENGE_MAX_AGE_SECONDS,
    path: '/',
  });
}

export async function getMfaChallengeCookie(): Promise<string | null> {
  const cookieStore = await cookies();
  return cookieStore.get(MFA_CHALLENGE_COOKIE_NAME)?.value || null;
}

export async function clearMfaChallengeCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(MFA_CHALLENGE_COOKIE_NAME);
}

/**
 * Server-side guard: Ensures the user is logged in.
 * Redirects unauthenticated or replaced-session users to /login safely.
 */
export async function requireAuth(): Promise<User> {
  const { session, revokeReason } = await getSessionWithStatus();
  if (!session) {
    if (revokeReason === 'REPLACED_BY_NEW_LOGIN') {
      redirect('/login?reason=session_replaced');
    }
    redirect('/login');
  }
  return session.user;
}

/**
 * Server-side guard: Ensures the user has one of the required roles.
 * Redirects or throws if role does not match.
 */
export async function requireRole(allowedRoles: UserRole[]): Promise<User> {
  const user = await requireAuth();
  if (!allowedRoles.includes(user.role)) {
    redirect('/login');
  }
  return user;
}
