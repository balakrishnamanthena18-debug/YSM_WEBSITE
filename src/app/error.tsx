'use client';

import React, { useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

export default function GlobalError({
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
      <div className="w-full max-w-md rounded-2xl bg-white border border-[#E3ECEA] p-8 shadow-xs text-center space-y-5">
        <div className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-[#EBF7F5] text-[#176B68] mx-auto">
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
            Temporary Service Interruption
          </p>
          <h1 className="text-2xl font-extrabold text-[#111817] tracking-tight">
            Something went wrong
          </h1>
          <p className="text-sm text-[#586765] leading-relaxed">
            We encountered an unexpected issue loading this page. Your account and learning
            progress remain safe.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
          <button
            type="button"
            disabled={isPending}
            onClick={handleRetry}
            className="w-full sm:w-auto px-5 py-2.5 rounded-lg bg-[#176B68] hover:bg-[#104E4D] text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-60"
          >
            {isPending ? 'Retrying...' : 'Try Again'}
          </button>
          <Link
            href="/"
            className="w-full sm:w-auto px-5 py-2.5 rounded-lg border border-[#E3ECEA] bg-white hover:bg-[#F8FAFA] text-[#111817] text-xs font-bold transition-colors"
          >
            Return to Homepage
          </Link>
        </div>
      </div>
    </main>
  );
}
