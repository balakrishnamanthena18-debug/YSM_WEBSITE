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
              src="/images/logo/ysm-brand-logo.webp"
              alt="YSM Infotech"
              className="h-11 w-auto mx-auto mb-3 object-contain"
            />
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#E6F4F8] border border-[#094860]/20 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#094860]">
              <span className="w-1.5 h-1.5 rounded-full bg-[#094860]" aria-hidden="true" />
              Credential Verification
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
