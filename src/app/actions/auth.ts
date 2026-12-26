'use server';

import { redirect } from 'next/navigation';
import { headers } from 'next/headers';
import { findUserByEmail, findUserById, createUser, logAuditAction } from '@/lib/db';
import { hashPassword, verifyPassword } from '@/lib/auth/crypto';
import {
  clearMfaChallengeCookie,
  createSession,
  destroySession,
  getMfaChallengeCookie,
  setMfaChallengeCookie,
} from '@/lib/auth/session';
import {
  checkLoginRateLimit,
  checkMfaRecoveryRateLimit,
  checkMfaVerifyRateLimit,
  checkRegistrationRateLimit,
} from '@/lib/auth/rate-limit';
import {
  confirmMfaEnrollmentAndEnable,
  createMfaChallenge,
  getActiveMfaChallenge,
  getUserMfaStatus,
  isSingleSessionMfaSchemaReady,
  prepareMfaEnrollment,
  verifyMfaLoginOtp,
  verifyMfaRecoveryCode,
} from '@/lib/auth/session-mfa-store';
import {
  sendWelcomeEmail,
  sendAdminLifecycleAlertEmail,
  sendMfaSecurityAlertEmail,
} from '@/lib/email/mailer';
import { recordAdminNotification } from '@/lib/notifications/admin-notifications';
import { UserRole } from '@/lib/db/schema';

async function getActionClientIp(): Promise<string> {
  try {
    const h = await headers();
    const xff = h.get('x-forwarded-for');
    if (xff) {
      const first = xff.split(',')[0]?.trim();
      if (first) return first;
    }
    return h.get('x-real-ip')?.trim() || 'unknown';
  } catch {
    return 'unknown';
  }
}

async function safeLogAudit(
  userId: string,
  action: string,
  entityType: string,
  entityId: string,
  metadata?: Record<string, unknown>
): Promise<void> {
  try {
    await logAuditAction(userId, action, entityType, entityId, metadata);
  } catch (err) {
    console.error('[AUTH AUDIT] Failed to persist audit log:', err instanceof Error ? err.message : 'Unknown error');
  }
}

export interface AuthActionResult {
  success: boolean;
  error?: string;
  redirectTo?: string;
  mfaRequired?: boolean;
  mfaSetupRequired?: boolean;
  otpAuthUri?: string;
  manualKey?: string;
  recoveryCodes?: string[];
  remainingRecoveryCodes?: number;
}

/**
 * Handle student/admin/instructor login.
 */
function sanitizeRedirectPath(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) return null;
  return trimmed;
}

export async function loginAction(
  prevState: AuthActionResult | null,
  formData: FormData
): Promise<AuthActionResult> {
  const email = formData.get('email')?.toString().trim().toLowerCase();
  const password = formData.get('password')?.toString();
  const requestedRedirect = sanitizeRedirectPath(formData.get('redirectTo')?.toString());

  if (!email || !password) {
    return { success: false, error: 'Email and password are required.' };
  }

  const clientIp = await getActionClientIp();
  const rateLimit = await checkLoginRateLimit(email, clientIp);
  if (!rateLimit.allowed) {
    return {
      success: false,
      error: 'Too many sign-in attempts. Please wait a few minutes and try again.',
    };
  }

  const user = await findUserByEmail(email);
  if (!user || !user.isActive) {
    return { success: false, error: 'Invalid email or password.' };
  }

  const isValid = verifyPassword(password, user.passwordHash, user.salt);
  if (!isValid) {
    await safeLogAudit(user.id, 'USER_LOGIN_FAILED', 'User', user.id, { role: user.role });
    return { success: false, error: 'Invalid email or password.' };
  }

  const mfaStatus = await getUserMfaStatus(user.id);
  const mandatoryMfa = process.env.REQUIRE_MANDATORY_MFA === 'true' && user.role === 'student';

  if (mfaStatus.schemaReady && mfaStatus.isEnabled) {
    const challenge = await createMfaChallenge({
      userId: user.id,
      purpose: 'LOGIN_VERIFY',
    });
    await setMfaChallengeCookie(challenge.rawToken);
    return {
      success: false,
      mfaRequired: true,
      mfaSetupRequired: false,
    };
  }

  if (mfaStatus.schemaReady && mandatoryMfa && !mfaStatus.isEnabled) {
    const challenge = await createMfaChallenge({
      userId: user.id,
      purpose: 'LOGIN_ENROLL',
      ttlSeconds: 600,
    });
    await setMfaChallengeCookie(challenge.rawToken);
    const enrollment = await prepareMfaEnrollment({
      userId: user.id,
      email: user.email,
    });
    return {
      success: false,
      mfaRequired: true,
      mfaSetupRequired: true,
      otpAuthUri: enrollment.otpAuthUri,
      manualKey: enrollment.manualKey,
    };
  }

  await createSession(user);

  await safeLogAudit(user.id, 'USER_LOGIN', 'User', user.id, {
    role: user.role,
  });

  const redirectTo =
    requestedRedirect ||
    (user.role === 'admin'
      ? '/admin'
      : user.role === 'instructor'
      ? '/admin/courses'
      : '/learning');

  return { success: true, redirectTo };
}

function resolveDefaultRedirect(role: UserRole, requestedRedirect: string | null): string {
  return (
    requestedRedirect ||
    (role === 'admin'
      ? '/admin'
      : role === 'instructor'
      ? '/admin/courses'
      : '/learning')
  );
}

/**
 * Complete login by verifying a 6-digit RFC 6238 TOTP code.
 */
export async function verifyMfaLoginAction(
  prevState: AuthActionResult | null,
  formData: FormData
): Promise<AuthActionResult> {
  void prevState;
  const otpCode = formData.get('otpCode')?.toString().trim() || '';
  const requestedRedirect = sanitizeRedirectPath(formData.get('redirectTo')?.toString());

  const rawChallengeToken = await getMfaChallengeCookie();
  if (!rawChallengeToken) {
    return { success: false, error: 'Your sign-in session expired. Please sign in again.' };
  }

  const challenge = await getActiveMfaChallenge(rawChallengeToken);
  if (!challenge || challenge.purpose !== 'LOGIN_VERIFY') {
    await clearMfaChallengeCookie();
    return { success: false, error: 'Your sign-in session expired. Please sign in again.' };
  }

  const clientIp = await getActionClientIp();
  const rateCheck = await checkMfaVerifyRateLimit(challenge.userId, clientIp);
  if (!rateCheck.allowed) {
    return { success: false, error: 'Too many verification attempts. Please wait a few minutes.' };
  }

  const result = await verifyMfaLoginOtp({ rawChallengeToken, otpCode });
  if (!result.success || !result.userId) {
    if (result.locked) {
      await clearMfaChallengeCookie();
    }
    return { success: false, error: result.error || 'Invalid authenticator code.' };
  }

  const user = await findUserById(result.userId);
  if (!user || !user.isActive) {
    await clearMfaChallengeCookie();
    return { success: false, error: 'Account is inactive or unavailable.' };
  }

  await clearMfaChallengeCookie();
  await createSession(user);
  await safeLogAudit(user.id, 'USER_MFA_VERIFIED', 'User', user.id, { method: 'totp' });
  await safeLogAudit(user.id, 'USER_LOGIN', 'User', user.id, { role: user.role, mfa: true });

  return {
    success: true,
    redirectTo: resolveDefaultRedirect(user.role, requestedRedirect),
  };
}

/**
 * Confirm initial TOTP enrollment during login and issue one-time recovery codes.
 */
export async function confirmMfaEnrollmentAction(
  prevState: AuthActionResult | null,
  formData: FormData
): Promise<AuthActionResult> {
  void prevState;
  const otpCode = formData.get('otpCode')?.toString().trim() || '';
  const requestedRedirect = sanitizeRedirectPath(formData.get('redirectTo')?.toString());

  const rawChallengeToken = await getMfaChallengeCookie();
  if (!rawChallengeToken) {
    return { success: false, error: 'MFA setup session expired. Please sign in again.' };
  }

  const challenge = await getActiveMfaChallenge(rawChallengeToken);
  if (!challenge || challenge.purpose !== 'LOGIN_ENROLL') {
    await clearMfaChallengeCookie();
    return { success: false, error: 'MFA setup session expired. Please sign in again.' };
  }

  const clientIp = await getActionClientIp();
  const rateCheck = await checkMfaVerifyRateLimit(challenge.userId, clientIp);
  if (!rateCheck.allowed) {
    return { success: false, error: 'Too many verification attempts. Please wait a few minutes.' };
  }

  const result = await confirmMfaEnrollmentAndEnable({ rawChallengeToken, otpCode });
  if (!result.success || !result.userId) {
    return { success: false, error: result.error || 'Unable to verify authenticator code.' };
  }

  const user = await findUserById(result.userId);
  if (!user || !user.isActive) {
    await clearMfaChallengeCookie();
    return { success: false, error: 'Account is inactive or unavailable.' };
  }

  await clearMfaChallengeCookie();
  await createSession(user);
  await safeLogAudit(user.id, 'USER_MFA_ENROLLED', 'User', user.id, { role: user.role });
  await safeLogAudit(user.id, 'USER_LOGIN', 'User', user.id, { role: user.role, mfa: true });

  sendMfaSecurityAlertEmail({
    toEmail: user.email,
    recipientName: user.name,
    eventTitle: 'Two-Factor Authentication Enabled',
    eventDetail: 'Authenticator app two-factor authentication was enabled on your YSM Infotech LMS account.',
  }).catch(() => {});

  return {
    success: true,
    recoveryCodes: result.recoveryCodes,
    redirectTo: resolveDefaultRedirect(user.role, requestedRedirect),
  };
}

/**
 * Complete login using a single-use MFA recovery code.
 */
export async function verifyMfaRecoveryAction(
  prevState: AuthActionResult | null,
  formData: FormData
): Promise<AuthActionResult> {
  void prevState;
  const recoveryCode = formData.get('recoveryCode')?.toString().trim() || '';
  const requestedRedirect = sanitizeRedirectPath(formData.get('redirectTo')?.toString());

  const rawChallengeToken = await getMfaChallengeCookie();
  if (!rawChallengeToken) {
    return { success: false, error: 'Your sign-in session expired. Please sign in again.' };
  }

  const challenge = await getActiveMfaChallenge(rawChallengeToken);
  if (!challenge || challenge.purpose !== 'LOGIN_VERIFY') {
    await clearMfaChallengeCookie();
    return { success: false, error: 'Your sign-in session expired. Please sign in again.' };
  }

  const clientIp = await getActionClientIp();
  const rateCheck = await checkMfaRecoveryRateLimit(challenge.userId, clientIp);
  if (!rateCheck.allowed) {
    return { success: false, error: 'Too many recovery attempts. Please wait a few minutes.' };
  }

  const result = await verifyMfaRecoveryCode({ rawChallengeToken, recoveryCode });
  if (!result.success || !result.userId) {
    if (result.locked) {
      await clearMfaChallengeCookie();
    }
    return { success: false, error: result.error || 'Invalid recovery code.' };
  }

  const user = await findUserById(result.userId);
  if (!user || !user.isActive) {
    await clearMfaChallengeCookie();
    return { success: false, error: 'Account is inactive or unavailable.' };
  }

  await clearMfaChallengeCookie();
  await createSession(user);
  await safeLogAudit(user.id, 'USER_MFA_RECOVERY_USED', 'User', user.id, {
    remainingCodes: result.remainingCodes ?? 0,
  });
  await safeLogAudit(user.id, 'USER_LOGIN', 'User', user.id, { role: user.role, mfa: 'recovery' });

  sendMfaSecurityAlertEmail({
    toEmail: user.email,
    recipientName: user.name,
    eventTitle: 'MFA Recovery Code Used',
    eventDetail: `A one-time MFA recovery code was used to sign in. Remaining recovery codes: ${result.remainingCodes ?? 0}.`,
  }).catch(() => {});

  return {
    success: true,
    remainingRecoveryCodes: result.remainingCodes,
    redirectTo: resolveDefaultRedirect(user.role, requestedRedirect),
  };
}

/**
 * Handle new student registration.
 */
export async function registerAction(
  prevState: AuthActionResult | null,
  formData: FormData
): Promise<AuthActionResult> {
  const name = formData.get('name')?.toString().trim();
  const email = formData.get('email')?.toString().trim().toLowerCase();
  const password = formData.get('password')?.toString();
  const phone = formData.get('phone')?.toString().trim();
  const requestedRedirect = sanitizeRedirectPath(formData.get('redirectTo')?.toString());

  if (!name || !email || !password) {
    return { success: false, error: 'Full name, email, and password are required.' };
  }

  if (!phone || phone.replace(/\D/g, '').length < 10) {
    return { success: false, error: 'Please enter a valid 10-digit mobile number.' };
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) {
    return { success: false, error: 'Please enter a valid email address.' };
  }

  if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return {
      success: false,
      error: 'Password must be at least 8 characters and include both letters and numbers.',
    };
  }

  const clientIp = await getActionClientIp();
  const rateLimit = await checkRegistrationRateLimit(email, clientIp);
  if (!rateLimit.allowed) {
    return {
      success: false,
      error: 'Too many registration attempts. Please wait a few minutes and try again.',
    };
  }

  const genericDuplicateMsg =
    'Unable to complete registration with these details. If you already have an account, please sign in or reset your password.';

  const existing = await findUserByEmail(email);
  if (existing) {
    return { success: false, error: genericDuplicateMsg };
  }

  const { hash, salt } = hashPassword(password);
  const now = new Date().toISOString();

  let newUser;
  try {
    newUser = await createUser({
      id: `usr_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      email,
      passwordHash: hash,
      salt,
      name,
      phone,
      role: 'student',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    if (code === '23505') {
      return { success: false, error: genericDuplicateMsg };
    }
    throw err;
  }

  await safeLogAudit(newUser.id, 'USER_REGISTERED', 'User', newUser.id, {
    role: newUser.role,
  });

  sendWelcomeEmail({ toEmail: newUser.email, recipientName: newUser.name }).catch(() => {});

  recordAdminNotification({
    dedupeKey: `reg_${newUser.id}`,
    eventType: 'NEW_REGISTRATION',
    title: `New student registered: ${newUser.name}`,
    message: `${newUser.email} registered. Status: Active • Purchase: Never purchased`,
    studentId: newUser.id,
    linkUrl: `/admin/students/${newUser.id}`,
  }).then((res) => {
    if (res.inserted) {
      sendAdminLifecycleAlertEmail({
        title: `New Student Registration: ${newUser.name}`,
        summary: 'A new student account was created on YSM Infotech LMS.',
        details: [
          `Student: ${newUser.name}`,
          `Email: ${newUser.email}`,
          `Account Status: Active`,
          `Purchase Status: Registered (No Purchase Yet)`,
        ],
        actionLabel: 'View Student 360',
        actionPath: `/admin/students/${newUser.id}`,
      }).catch(() => {});
    }
  }).catch(() => {});

  const mandatoryMfa = process.env.REQUIRE_MANDATORY_MFA === 'true';
  const schemaReady = await isSingleSessionMfaSchemaReady();
  if (mandatoryMfa && schemaReady) {
    try {
      const challenge = await createMfaChallenge({
        userId: newUser.id,
        purpose: 'LOGIN_ENROLL',
        ttlSeconds: 600,
      });
      const enrollment = await prepareMfaEnrollment({
        userId: newUser.id,
        email: newUser.email,
      });
      await setMfaChallengeCookie(challenge.rawToken);
      return {
        success: false,
        mfaRequired: true,
        mfaSetupRequired: true,
        otpAuthUri: enrollment.otpAuthUri,
        manualKey: enrollment.manualKey,
      };
    } catch {
      await clearMfaChallengeCookie();
      return {
        success: false,
        error:
          'Your account was created, but two-factor setup could not be initialized. Please sign in to complete setup.',
      };
    }
  }

  await createSession(newUser);

  return { success: true, redirectTo: requestedRedirect || '/learning' };
}

/**
 * Handle user logout.
 */
export async function logoutAction(): Promise<void> {
  await destroySession();
  redirect('/login');
}

/**
 * One-click demo login helper for seamless role switching during local development/testing.
 * STRICT ENVIRONMENT ENFORCEMENT:
 * Must satisfy BOTH:
 * 1. NODE_ENV !== 'production'
 * 2. ENABLE_DEMO_LOGIN === 'true'
 * In production or without the explicit flag, this action strictly throws and never creates a session.
 */
export async function demoLoginAction(role: UserRole): Promise<void> {
  const isDevOrTest = process.env.NODE_ENV !== 'production';
  const isDemoExplicitlyEnabled = process.env.ENABLE_DEMO_LOGIN === 'true';

  if (!isDevOrTest || !isDemoExplicitlyEnabled) {
    throw new Error('UNAUTHORIZED: Demo login is strictly disabled in this environment.');
  }

  const allowedRoles: UserRole[] = ['student', 'instructor', 'admin'];
  if (!allowedRoles.includes(role)) {
    throw new Error('INVALID_ROLE: Unrecognized demo role specified.');
  }

  let email = 'student@ysminfotech.com';
  if (role === 'admin') email = 'demo73313@gmail.com';
  if (role === 'instructor') email = 'instructor@ysminfotech.com';

  const user = await findUserByEmail(email);
  if (!user || !user.isActive) {
    throw new Error('Demo account not found or deactivated.');
  }

  await createSession(user);
  logAuditAction(user.id, 'DEMO_LOGIN', 'User', user.id, { role });

  const dest = role === 'admin' ? '/admin' : '/learning';
  redirect(dest);
}
