import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

/**
 * Legacy link-based reset route retired in favor of 6-digit OTP verification.
 * Any old ?token=... links are redirected to the OTP recovery flow and rejected.
 */
export default function ResetPasswordPage() {
  redirect('/forgot-password');
}
