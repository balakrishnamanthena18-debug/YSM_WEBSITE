import React from 'react';
import { Navbar } from '@/components/Navbar';
import { Footer } from '@/components/Footer';
import { Container } from '@/components/ui/Container';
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
    <div className="min-h-screen flex flex-col bg-[#F2F8FA]">
      <Navbar />
      <main className="flex-1 flex items-center justify-center py-12 px-4">
        <Container className="max-w-md w-full">
          <ActivateAccountClient
            token={token}
            valid={check.valid}
            reason={check.reason}
            email={check.email}
            name={check.name}
          />
        </Container>
      </main>
      <Footer />
    </div>
  );
}
