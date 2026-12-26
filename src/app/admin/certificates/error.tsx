'use client';

import React, { useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

export default function AdminCertificatesError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const handleRetry = () => {
    startTransition(() => {
      router.refresh();
      reset();
    });
  };

  return (
    <main className="min-h-[70vh] flex items-center justify-center bg-[#F8FAFA] px-4 py-16">
      <div className="w-full max-w-md rounded-2xl bg-white border border-[#E2E8F0] p-8 shadow-xs text-center space-y-5">
        <div className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-amber-50 text-amber-700 border border-amber-200 mx-auto">
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="8" x2="12" y2="12" />
            <line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
        </div>

        <div className="space-y-2">
          <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#176B68]">
            Certificate Registry Unavailable
          </p>
          <h1 className="text-xl font-extrabold text-[#102B46] tracking-tight">
            Could not load Certificates
          </h1>
          <p className="text-xs text-[#475569] leading-relaxed">
            A temporary database or server issue prevented loading the certificate registry. No
            certificate records were modified.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
          <button
            type="button"
            disabled={isPending}
            onClick={handleRetry}
            className="w-full sm:w-auto px-5 py-2.5 rounded-lg bg-[#176B68] hover:bg-[#104E4D] text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-60"
          >
            {isPending ? 'Retrying...' : 'Retry Loading'}
          </button>
          <Link
            href="/admin"
            className="w-full sm:w-auto px-5 py-2.5 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[#102B46] text-xs font-bold transition-colors"
          >
            Back to Admin Dashboard
          </Link>
        </div>
      </div>
    </main>
  );
}
