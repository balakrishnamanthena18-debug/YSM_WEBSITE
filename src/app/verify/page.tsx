import React from 'react';
import type { Metadata } from 'next';
import { Container } from '@/components/ui/Container';
import { PublicVerifyClient } from '@/components/certificates/PublicVerifyClient';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Verify Certificate | YSM Infotech',
  description: 'Verify the authenticity of an official YSM Infotech course completion certificate.',
};

interface VerifyPageProps {
  searchParams: Promise<{ code?: string }>;
}

export default async function PublicVerifyPage({ searchParams }: VerifyPageProps) {
  const { code } = await searchParams;

  return (
    <div className="py-12 sm:py-16 bg-[#F2F8FA] min-h-[75vh]">
      <Container>
        <div className="max-w-2xl mx-auto space-y-6">
          <div className="text-center space-y-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/logo/ysm-brand-logo.png"
              alt="YSM Infotech"
              className="h-10 w-auto mx-auto mb-3 object-contain"
            />
            <span className="font-mono text-xs font-bold uppercase tracking-wider text-[#094860] block">
              YSM INFOTECH CREDENTIAL VERIFICATION
            </span>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#082734]">
              Verify Certificate Authenticity
            </h1>
            <p className="text-xs sm:text-sm text-[#4C6670]">
              Enter a certificate number (e.g., YSM-CERT-2026-...) or verification code to confirm credential status.
            </p>
          </div>

          <PublicVerifyClient initialCode={code || ''} />
        </div>
      </Container>
    </div>
  );
}
