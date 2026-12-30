'use client';

import React from 'react';
import Link from 'next/link';

interface AuthShellProps {
  title: string;
  subtitle: string;
  badge?: string;
  children: React.ReactNode;
}

/**
 * Shared enterprise authentication card layout for YSM Infotech LMS.
 * Uses the brand white, deep-navy (#082734), and deep-teal (#094860) palette.
 */
export function AuthShell({ title, subtitle, badge, children }: AuthShellProps) {
  return (
    <main className="min-h-screen bg-[#F2F8FA] flex flex-col justify-center py-10 px-4 sm:px-6 lg:px-8">
      <div className="mx-auto w-full max-w-[440px]">
        {/* Brand Header */}
        <div className="text-center mb-7">
          <Link
            href="/"
            className="inline-flex items-center justify-center mb-4 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-[#094860] rounded-lg"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/logo/ysm-brand-logo.webp"
              alt="YSM Infotech"
              className="h-11 w-auto mx-auto object-contain"
            />
          </Link>
          {badge && (
            <div className="mb-2.5">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#E6F4F8] border border-[#094860]/20 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#094860]">
                <span className="w-1.5 h-1.5 rounded-full bg-[#094860]" aria-hidden="true" />
                {badge}
              </span>
            </div>
          )}
          <h1 className="text-2xl font-bold tracking-tight text-[#082734]">
            {title}
          </h1>
          <p className="text-[13px] text-[#4C6670] mt-1.5 leading-relaxed">
            {subtitle}
          </p>
        </div>

        {/* Authentication Card */}
        <div className="bg-white rounded-2xl border border-[#D7E7ED] shadow-[0_8px_30px_rgba(16,43,70,0.06)] overflow-hidden">
          <div className="h-1 bg-gradient-to-r from-[#082734] via-[#094860] to-[#0EA5B7]" aria-hidden="true" />
          <div className="p-6 sm:p-8">{children}</div>
        </div>

        {/* Subtle Footer Trust Indicator */}
        <div className="mt-6 flex items-center justify-center gap-4 text-[11px] text-[#556D76]">
          <span className="inline-flex items-center gap-1.5">
            <svg className="w-3.5 h-3.5 text-[#094860]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <rect x="3" y="11" width="18" height="11" rx="2" />
              <path d="M7 11V7a5 5 0 0 1 10 0v4" />
            </svg>
            TLS Encrypted Session
          </span>
          <span className="text-[#CBD6D4]" aria-hidden="true">&bull;</span>
          <span className="inline-flex items-center gap-1.5">
            <svg className="w-3.5 h-3.5 text-[#094860]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              <path d="m9 12 2 2 4-4" />
            </svg>
            MFA Protected
          </span>
        </div>
      </div>
    </main>
  );
}
