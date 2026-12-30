'use server';

import crypto from 'node:crypto';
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
import { activateStudentAccountWithToken } from '@/lib/auth/student-activation';
import {
  checkActivationRateLimit,
  checkLoginRateLimit,
  checkMfaEmailOtpSendRateLimit,
  checkMfaRecoveryRateLimit,
  checkMfaVerifyRateLimit,
  checkRegistrationRateLimit,
} from '@/lib/auth/rate-limit';
import {
  confirmMfaEnrollmentAndEnable,
  createMfaChallenge,
  getActiveMfaChallenge,
  getMfaPolicySettings,
  getUserMfaStatus,
  isSingleSessionMfaSchemaReady,
  issueMfaEmailOtp,
  prepareMfaEnrollment,
  resolveStudentMfaPolicyMethods,
  verifyMfaEmailOtp,
  verifyMfaLoginOtp,
  verifyMfaRecoveryCode,
  type MfaVerificationMethod,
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
  availableMethods?: MfaVerificationMethod[];
  totpEnrolled?: boolean;
  emailOtpSent?: boolean;
  cooldownSeconds?: number;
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

  if (mfaStatus.schemaReady && user.role === 'student') {
    const mfaRes = await initiateStudentDualMfaChallenge(user, mfaStatus.isEnabled);
    if (mfaRes) return mfaRes;
  } else if (mfaStatus.schemaReady && mfaStatus.isEnabled) {
    // Admin / Instructor optional MFA when enrolled
    const challenge = await createMfaChallenge({
      userId: user.id,
      purpose: 'LOGIN_VERIFY',
    });
    await setMfaChallengeCookie(challenge.rawToken);
    return {
      success: false,
      mfaRequired: true,
      mfaSetupRequired: false,
      availableMethods: ['totp'],
      totpEnrolled: true,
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

async function initiateStudentDualMfaChallenge(
  user: { id: string; email: string; name: string },
  isTotpEnrolled: boolean
): Promise<AuthActionResult | null> {
  const policy = await getMfaPolicySettings();
  const plan = resolveStudentMfaPolicyMethods(policy, isTotpEnrolled);
  if (!plan.mfaRequired) return null;

  if (plan.misconfigured) {
    await clearMfaChallengeCookie();
    return {
      success: false,
      error:
        'Two-factor authentication is required for your account, but no verification method is currently available. Please contact YSM Infotech support.',
    };
  }

  const purpose = isTotpEnrolled || !plan.methods.includes('totp') ? 'LOGIN_VERIFY' : 'LOGIN_ENROLL';
  const challenge = await createMfaChallenge({
    userId: user.id,
    purpose,
    ttlSeconds: purpose === 'LOGIN_ENROLL' ? 600 : 300,
  });
  await setMfaChallengeCookie(challenge.rawToken);

  // Only Email OTP permitted: send email OTP immediately and fail closed on SMTP failure
  if (plan.methods.length === 1 && plan.methods[0] === 'email_otp') {
    const emailRes = await issueMfaEmailOtp({
      rawChallengeToken: challenge.rawToken,
      email: user.email,
      name: user.name,
    });
    if (!emailRes.success) {
      await clearMfaChallengeCookie();
      return {
        success: false,
        error:
          emailRes.error ||
          'Unable to send verification code email right now. Please contact YSM Infotech support.',
      };
    }
    return {
      success: false,
      mfaRequired: true,
      mfaSetupRequired: false,
      availableMethods: ['email_otp'],
      totpEnrolled: isTotpEnrolled,
      emailOtpSent: true,
    };
  }

  // TOTP available (either TOTP-only or both TOTP + Email OTP)
  let otpAuthUri: string | undefined;
  let manualKey: string | undefined;
  if (!isTotpEnrolled && plan.methods.includes('totp')) {
    const enrollment = await prepareMfaEnrollment({
      userId: user.id,
      email: user.email,
    });
    otpAuthUri = enrollment.otpAuthUri;
    manualKey = enrollment.manualKey;
  }

  return {
    success: false,
    mfaRequired: true,
    mfaSetupRequired: !isTotpEnrolled && plan.methods.includes('totp'),
    availableMethods: plan.methods,
    totpEnrolled: isTotpEnrolled,
    otpAuthUri,
    manualKey,
  };
}

/**
 * Send or resend a 6-digit Email OTP for the active MFA challenge.
 */
export async function sendMfaEmailOtpAction(): Promise<AuthActionResult> {
  const rawChallengeToken = await getMfaChallengeCookie();
  if (!rawChallengeToken) {
    return { success: false, error: 'Your sign-in session expired. Please sign in again.' };
  }

  const challenge = await getActiveMfaChallenge(rawChallengeToken);
  if (!challenge) {
    await clearMfaChallengeCookie();
    return { success: false, error: 'Your sign-in session expired. Please sign in again.' };
  }

  const user = await findUserById(challenge.userId);
  if (!user || !user.isActive || user.role !== 'student') {
    await clearMfaChallengeCookie();
    return { success: false, error: 'Account is inactive or unavailable.' };
  }

  const policy = await getMfaPolicySettings();
  const plan = resolveStudentMfaPolicyMethods(policy, false);
  if (!plan.methods.includes('email_otp')) {
    return { success: false, error: 'Email OTP verification is not enabled by policy.' };
  }

  const clientIp = await getActionClientIp();
  const rateCheck = await checkMfaEmailOtpSendRateLimit(challenge.userId, clientIp);
  if (!rateCheck.allowed) {
    return { success: false, error: 'Too many email code requests. Please wait a few minutes.' };
  }

  const res = await issueMfaEmailOtp({
    rawChallengeToken,
    email: user.email,
    name: user.name,
  });
  if (!res.success) {
    return {
      success: false,
      cooldownSeconds: res.cooldownSeconds,
      error: res.error || 'Unable to send verification email right now.',
    };
  }

  await safeLogAudit(user.id, 'USER_MFA_EMAIL_OTP_SENT', 'User', user.id, { channel: 'email_otp' });
  return { success: false, mfaRequired: true, emailOtpSent: true };
}

/**
 * Verify a 6-digit Email OTP and create the authenticated session.
 */
export async function verifyMfaEmailOtpAction(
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
  if (!challenge) {
    await clearMfaChallengeCookie();
    return { success: false, error: 'Your sign-in session expired. Please sign in again.' };
  }

  const clientIp = await getActionClientIp();
  const rateCheck = await checkMfaVerifyRateLimit(challenge.userId, clientIp);
  if (!rateCheck.allowed) {
    return { success: false, error: 'Too many verification attempts. Please wait a few minutes.' };
  }

  const result = await verifyMfaEmailOtp({ rawChallengeToken, otpCode });
  if (!result.success || !result.userId) {
    if (result.locked) {
      await clearMfaChallengeCookie();
    }
    return { success: false, error: result.error || 'Invalid verification code.' };
  }

  const user = await findUserById(result.userId);
  if (!user || !user.isActive) {
    await clearMfaChallengeCookie();
    return { success: false, error: 'Account is inactive or unavailable.' };
  }

  await clearMfaChallengeCookie();
  await createSession(user);
  await safeLogAudit(user.id, 'USER_MFA_VERIFIED', 'User', user.id, { method: 'email_otp' });
  await safeLogAudit(user.id, 'USER_LOGIN', 'User', user.id, { role: user.role, mfa: 'email_otp' });

  return {
    success: true,
    redirectTo: resolveDefaultRedirect(user.role, requestedRedirect),
  };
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
      id: `usr_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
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

  const schemaReady = await isSingleSessionMfaSchemaReady();
  if (schemaReady) {
    try {
      const mfaRes = await initiateStudentDualMfaChallenge(newUser, false);
      if (mfaRes) return mfaRes;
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

export async function activateStudentAccountPageAction(
  prevState: AuthActionResult | null,
  formData: FormData
): Promise<AuthActionResult> {
  void prevState;
  const clientIp = await getActionClientIp();
  const rl = await checkActivationRateLimit(clientIp);
  if (!rl.allowed) {
    return {
      success: false,
      error: rl.unavailable
        ? 'Account activation is temporarily unavailable. Please try again shortly.'
        : 'Too many activation attempts. Please wait 15 minutes and try again.',
    };
  }

  const token = formData.get('token')?.toString().trim() || '';
  const password = formData.get('password')?.toString() || '';
  const confirmPassword = formData.get('confirmPassword')?.toString() || '';

  if (password.length < 8) {
    return { success: false, error: 'Password must be at least 8 characters long.' };
  }
  if (password !== confirmPassword) {
    return { success: false, error: 'Passwords do not match.' };
  }

  const res = await activateStudentAccountWithToken({
    rawToken: token,
    newPassword: password,
  });
  if (!res.success || !res.userId) {
    return { success: false, error: res.error || 'Unable to activate account.' };
  }

  await safeLogAudit(res.userId, 'STUDENT_ACCOUNT_ACTIVATED', 'User', res.userId, {
    email: res.email,
  });

  redirect('/login?activated=1');
}
