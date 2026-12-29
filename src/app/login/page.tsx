import React from 'react';
import type { Metadata } from 'next';
import { LoginView } from '@/components/auth/LoginView';

export const metadata: Metadata = {
  title: 'Sign In | YSM Infotech Learning Management System',
  description: 'Access your enrolled technology training programs, labs, and certification records.',
};

interface LoginPageProps {
  searchParams: Promise<{ reset?: string; activated?: string; redirectTo?: string; reason?: string }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  return (
    <LoginView
      resetSuccess={params.reset === 'success'}
      activatedSuccess={params.activated === '1'}
      sessionReplaced={params.reason === 'session_replaced'}
      redirectTo={params.redirectTo}
    />
  );
}
