import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { User, UserRole } from '../db/schema';
import { findUserById } from '../db';
import { signPayload, verifySignedPayload } from './crypto';

const SESSION_COOKIE_NAME = 'ysm_session';
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 days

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
  exp: number;
}

/**
 * Creates an encrypted/signed session cookie for authenticated users.
 */
export async function createSession(user: User): Promise<void> {
  const secret = getSessionSecret();
  const cookieStore = await cookies();
  const payload: SessionPayload = {
    userId: user.id,
    email: user.email,
    role: user.role,
    name: user.name,
    sessionVersion: user.sessionVersion ?? 1,
    exp: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SECONDS,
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
 * Retrieves and validates the current user session.
 * Fails safely if secret is invalid in production.
 */
export async function getSession(): Promise<{ user: User } | null> {
  let secret: string;
  try {
    secret = getSessionSecret();
  } catch {
    // Fail safely in production without leaking secrets or crashing whole page
    console.error('[AUTH FAILURE] Session verification aborted due to invalid session secret configuration.');
    return null;
  }

  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;

  const payload = verifySignedPayload<SessionPayload>(token, secret);
  if (!payload) return null;

  // Check expiration
  if (payload.exp < Math.floor(Date.now() / 1000)) {
    return null;
  }

  const user = await findUserById(payload.userId);
  if (!user || !user.isActive) return null;

  // MED-02: Invalidate sessions issued prior to password reset
  const currentVersion = user.sessionVersion ?? 1;
  if (typeof payload.sessionVersion !== 'number' || payload.sessionVersion !== currentVersion) {
    return null;
  }

  return { user };
}

/**
 * Destroys the current session cookie.
 */
export async function destroySession(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
}

/**
 * Server-side guard: Ensures the user is logged in.
 * Redirects unauthenticated users to /login safely.
 */
export async function requireAuth(): Promise<User> {
  const session = await getSession();
  if (!session) {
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
