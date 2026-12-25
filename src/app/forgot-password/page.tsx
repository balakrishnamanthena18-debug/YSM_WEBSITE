import React from 'react';
import type { Metadata } from 'next';
import { ForgotPasswordView } from '@/components/auth/ForgotPasswordView';

export const metadata: Metadata = {
  title: 'Forgot Password | YSM Infotech Learning Management System',
  description: 'Request a secure password reset link for your YSM Infotech LMS account.',
};

export default function ForgotPasswordPage() {
  return <ForgotPasswordView />;
}
