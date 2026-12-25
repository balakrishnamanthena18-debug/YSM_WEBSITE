'use client';

import React from 'react';
import { ForgotPasswordView } from './ForgotPasswordView';

/**
 * Legacy ResetPasswordView replaced by the 2-step 6-digit OTP recovery view.
 */
export function ResetPasswordView() {
  return <ForgotPasswordView />;
}
