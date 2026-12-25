'use server';

import { redirect } from 'next/navigation';
import { findUserByEmail, createUser, logAuditAction } from '@/lib/db';
import { hashPassword, verifyPassword } from '@/lib/auth/crypto';
import { createSession, destroySession } from '@/lib/auth/session';
import { sendWelcomeEmail, sendAdminLifecycleAlertEmail } from '@/lib/email/mailer';
import { recordAdminNotification } from '@/lib/notifications/admin-notifications';
import { UserRole } from '@/lib/db/schema';

export interface AuthActionResult {
  success: boolean;
  error?: string;
  redirectTo?: string;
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

  const user = await findUserByEmail(email);
  if (!user || !user.isActive) {
    return { success: false, error: 'Invalid email or password.' };
  }

  const isValid = verifyPassword(password, user.passwordHash, user.salt);
  if (!isValid) {
    return { success: false, error: 'Invalid email or password.' };
  }

  await createSession(user);

  logAuditAction(user.id, 'USER_LOGIN', 'User', user.id, {
    email: user.email,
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

  if (password.length < 6) {
    return { success: false, error: 'Password must be at least 6 characters.' };
  }

  const existing = await findUserByEmail(email);
  if (existing) {
    return { success: false, error: 'An account with this email already exists.' };
  }

  const { hash, salt } = hashPassword(password);
  const now = new Date().toISOString();

  const newUser = await createUser({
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

  await createSession(newUser);

  logAuditAction(newUser.id, 'USER_REGISTERED', 'User', newUser.id, {
    email: newUser.email,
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
