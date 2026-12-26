'use server';

import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/auth/authorization';
import { logAuditAction } from '@/lib/db';
import { isEmailConfigured } from '@/lib/email/mailer';
import {
  updateMfaPolicySettings,
  type MfaMethodSelectionMode,
} from '@/lib/auth/session-mfa-store';

export async function updateMfaPolicyAction(input: {
  mandatoryForStudents: boolean;
  allowTotp: boolean;
  allowEmailOtp: boolean;
  selectionMode: MfaMethodSelectionMode;
}) {
  const admin = await requireAdmin();

  if (input.allowEmailOtp && !isEmailConfigured()) {
    if (!input.allowTotp || input.selectionMode === 'EMAIL_OTP_ONLY') {
      return {
        success: false,
        error:
          'Cannot rely on Email OTP because Gmail SMTP is not configured in this environment.',
      };
    }
  }

  const res = await updateMfaPolicySettings(input, admin.id);
  if (!res.success) {
    return res;
  }

  await logAuditAction(admin.id, 'ADMIN_UPDATED_MFA_POLICY', 'MfaPolicy', 'global', {
    mandatoryForStudents: input.mandatoryForStudents,
    allowTotp: input.allowTotp,
    allowEmailOtp: input.allowEmailOtp,
    selectionMode: input.selectionMode,
  });

  revalidatePath('/admin/settings');
  return { success: true, settings: res.settings };
}
