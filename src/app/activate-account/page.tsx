import React from 'react';
import { validateStudentActivationToken } from '@/lib/auth/student-activation';
import { ActivateAccountClient } from '@/components/auth/ActivateAccountClient';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Activate Student Account | YSM Infotech',
  description: 'Confirm your email address and set your password for the YSM Infotech Student Learning Portal.',
};

export default async function ActivateAccountPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const sp = await searchParams;
  const token = (sp.token || '').trim();
  const check = await validateStudentActivationToken(token);

  return (
    <ActivateAccountClient
      token={token}
      valid={check.valid}
      reason={check.reason}
      email={check.email}
      name={check.name}
    />
  );
}
