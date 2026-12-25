'use server';

import { headers } from 'next/headers';
import {
  findUserByEmail,
  createPasswordResetToken,
  verifyAndResetPasswordWithOtp,
  logAuditAction,
} from '@/lib/db';
import {
  generateOtpCode,
  generateToken,
  hashOtpCode,
  hashPassword,
} from '@/lib/auth/crypto';
import {
  checkOtpVerifyRateLimit,
  checkPasswordResetRateLimit,
} from '@/lib/auth/rate-limit';
import { isEmailConfigured, sendPasswordResetEmail } from '@/lib/email/mailer';

export interface PasswordResetActionResult {
  success: boolean;
  message?: string;
  error?: string;
  redirectTo?: string;
}

const GENERIC_OTP_REQUEST_MESSAGE =
  'If an account exists for that email address, a 6-digit verification code has been sent. Please check your inbox and spam folder.';

const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function getClientIp(): Promise<string> {
  const hdrs = await headers();
  const forwardedFor = hdrs.get('x-forwarded-for') || '';
  return (
    forwardedFor.split(',')[0]?.trim() ||
    hdrs.get('x-real-ip')?.trim() ||
    'unknown'
  );
}

/**
 * Step 1: Request a single-use, 10-minute 6-digit OTP verification code.
 * Always returns a generic success message regardless of whether the email exists.
 */
export async function requestPasswordResetAction(
  prevState: PasswordResetActionResult | null,
  formData: FormData
): Promise<PasswordResetActionResult> {
  const email = formData.get('email')?.toString().trim().toLowerCase() || '';

  if (!email || !EMAIL_REGEX.test(email)) {
    return { success: false, error: 'Please enter a valid email address.' };
  }

  const clientIp = await getClientIp();
  const rateCheck = await checkPasswordResetRateLimit(email, clientIp);
  if (!rateCheck.allowed) {
    return {
      success: false,
      error: rateCheck.unavailable
        ? 'Password reset service is temporarily unavailable. Please try again later.'
        : 'Too many verification code requests. Please wait a few minutes before trying again.',
    };
  }

  try {
    const user = await findUserByEmail(email);
    if (user && user.isActive) {
      const tokenId = `prt_${generateToken(12)}`;
      const otpCode = generateOtpCode();
      const tokenHash = hashOtpCode(tokenId, otpCode);
      const now = new Date();
      const expiresAt = new Date(now.getTime() + OTP_TTL_MS);

      await createPasswordResetToken({
        id: tokenId,
        userId: user.id,
        tokenHash,
        expiresAt: expiresAt.toISOString(),
        failedAttempts: 0,
        maxAttempts: 5,
        createdAt: now.toISOString(),
      });

      if (!isEmailConfigured()) {
        console.error(
          '[PASSWORD RESET] OTP delivery aborted: Gmail SMTP is not configured.'
        );
        return {
          success: false,
          error: 'Password reset email service is temporarily unavailable. Please try again later.',
        };
      }

      const mailRes = await sendPasswordResetEmail({
        toEmail: user.email,
        recipientName: user.name,
        otpCode,
      });
      if (!mailRes.sent) {
        console.error(
          `[PASSWORD RESET] OTP email delivery failed (${mailRes.errorCode || 'SMTP_ERROR'}).`
        );
        return {
          success: false,
          error: 'Unable to deliver verification code right now. Please try again later.',
        };
      }

      await logAuditAction(user.id, 'PASSWORD_RESET_OTP_REQUESTED', 'User', user.id, {
        channel: 'email_otp',
      });
    }
  } catch (err) {
    console.error(
      '[PASSWORD RESET] OTP request failed:',
      err instanceof Error ? err.message : 'Unknown error'
    );
    return {
      success: false,
      error: 'Unable to process your password reset request right now. Please try again later.',
    };
  }

  return {
    success: true,
    message: GENERIC_OTP_REQUEST_MESSAGE,
  };
}

/**
 * Step 2: Verify the 6-digit OTP and atomically update the user's password
 * while invalidating all prior sessions via session_version increment.
 */
export async function resetPasswordWithOtpAction(
  prevState: PasswordResetActionResult | null,
  formData: FormData
): Promise<PasswordResetActionResult> {
  const email = formData.get('email')?.toString().trim().toLowerCase() || '';
  const otp = formData.get('otp')?.toString().trim() || '';
  const password = formData.get('password')?.toString() || '';
  const confirmPassword = formData.get('confirmPassword')?.toString() || '';

  if (!email || !EMAIL_REGEX.test(email)) {
    return { success: false, error: 'Please enter a valid email address.' };
  }

  if (!/^\d{6}$/.test(otp)) {
    return {
      success: false,
      error: 'Please enter the complete 6-digit verification code.',
    };
  }

  if (!password || password.length < 8) {
    return {
      success: false,
      error: 'New password must be at least 8 characters long.',
    };
  }

  if (password !== confirmPassword) {
    return {
      success: false,
      error: 'Passwords do not match. Please re-enter both fields.',
    };
  }

  const clientIp = await getClientIp();
  const verifyRate = await checkOtpVerifyRateLimit(email, clientIp);
  if (!verifyRate.allowed) {
    return {
      success: false,
      error: verifyRate.unavailable
        ? 'Password reset service is temporarily unavailable. Please try again later.'
        : 'Too many verification attempts. Please wait before trying again.',
    };
  }

  const { hash, salt } = hashPassword(password);

  try {
    const result = await verifyAndResetPasswordWithOtp(email, otp, hash, salt);
    if (!result.success || !result.userId) {
      return {
        success: false,
        error: result.locked
          ? 'Too many incorrect code attempts. Please request a new 6-digit verification code.'
          : 'Invalid or expired verification code. Please check the code or request a new one.',
      };
    }

    await logAuditAction(result.userId, 'PASSWORD_RESET_COMPLETED', 'User', result.userId, {
      method: 'email_otp',
    });

    return {
      success: true,
      redirectTo: '/login?reset=success',
    };
  } catch (err) {
    console.error(
      '[PASSWORD RESET] OTP password update failed:',
      err instanceof Error ? err.message : 'Unknown error'
    );
    return {
      success: false,
      error: 'Unable to update your password right now. Please request a new verification code.',
    };
  }
}
