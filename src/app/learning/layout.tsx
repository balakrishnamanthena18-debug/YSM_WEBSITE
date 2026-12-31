import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSessionWithStatus } from '@/lib/auth/session';
import { logoutAction } from '@/app/actions/auth';
import { Container } from '@/components/ui/Container';
import { LearningHeaderNav } from '@/components/learning/LearningHeaderNav';

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function LearningPortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { session, revokeReason } = await getSessionWithStatus();

  if (!session) {
    if (revokeReason === 'REPLACED_BY_NEW_LOGIN') {
      redirect('/login?reason=session_replaced');
    }
    redirect('/login');
  }

  const { user } = session;

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-[#172B3A] flex flex-col selection:bg-[#094860]/15 selection:text-[#082734]">
      {/* Light-Theme Student Portal Navigation Bar */}
      <header className="sticky top-0 z-40 bg-white text-[#172B3A] border-b border-[#E2E8F0]">
        <Container>
          <div className="flex items-center justify-between h-16 gap-4">
            {/* Left Brand & Portal Title */}
            <div className="flex items-center gap-3.5">
              <Link href="/" className="inline-flex items-center gap-2 group">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/images/logo/ysm-brand-logo.webp"
                  alt="YSM Infotech"
                  className="h-9 w-auto object-contain"
                />
              </Link>
              <div className="hidden sm:flex items-center gap-2 border-l border-[#E2E8F0] pl-3">
                <span className="font-mono text-[10.5px] font-bold tracking-wider uppercase text-[#094860] bg-[#E6F4F8] border border-[#094860]/20 px-2 py-0.5 rounded">
                  Student Learning Portal
                </span>
              </div>
            </div>

            {/* Center Navigation Links */}
            <LearningHeaderNav />

            {/* Right User State & Actions */}
            <div className="flex items-center gap-3">
              {user.role === 'admin' && (
                <Link
                  href="/admin"
                  className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-[#FEF3C7] text-[#92400E] border border-[#F59E0B]/30 hover:bg-[#FDE68A] transition-colors"
                >
                  Admin Panel
                </Link>
              )}

              <div className="flex items-center gap-2.5 text-xs text-left">
                <div className="w-8 h-8 rounded-full bg-[#082734] text-white font-bold flex items-center justify-center text-xs">
                  {user.name.charAt(0).toUpperCase()}
                </div>
                <div className="hidden lg:block">
                  <span className="font-bold text-[#172B3A] block leading-tight">{user.name}</span>
                  <span className="text-[10px] text-[#64748B] uppercase font-mono">{user.role}</span>
                </div>
              </div>

              <form action={logoutAction}>
                <button
                  type="submit"
                  className="p-2 text-[#64748B] hover:text-[#082734] hover:bg-[#F1F5F9] rounded-lg transition-colors text-xs font-semibold cursor-pointer"
                  title="Sign out of portal"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                    <polyline points="16 17 21 12 16 7" />
                    <line x1="21" y1="12" x2="9" y2="12" />
                  </svg>
                </button>
              </form>
            </div>
          </div>
        </Container>
      </header>

      {/* Main Student Portal Viewport */}
      <main className="flex-1">{children}</main>
    </div>
  );
}
