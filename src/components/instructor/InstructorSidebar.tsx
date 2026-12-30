'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

interface InstructorSidebarProps {
  instructorName: string;
  instructorRole: string;
}

const NAV_ITEMS = [
  { href: '/instructor', label: 'Dashboard' },
  { href: '/instructor/courses', label: 'Assigned Courses' },
  { href: '/instructor/batches', label: 'Batches' },
  { href: '/instructor/students', label: 'Students' },
  { href: '/instructor/announcements', label: 'Announcements' },
  { href: '/instructor/profile', label: 'Profile' },
];

export function InstructorSidebar({
  instructorName,
  instructorRole,
}: InstructorSidebarProps) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navContent = (
    <div className="flex flex-col h-full bg-[#082F3A] text-white">
      <div className="px-5 py-5 border-b border-white/10">
        <div className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-[#22D3EE]">
          YSM Infotech LMS
        </div>
        <div className="text-base font-extrabold tracking-tight mt-0.5">
          Instructor Workspace
        </div>
      </div>

      <nav aria-label="Instructor navigation" className="flex-1 px-3 py-4 space-y-1">
        {NAV_ITEMS.map((item) => {
          const active =
            item.href === '/instructor'
              ? pathname === '/instructor'
              : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className={`block px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-colors ${
                active
                  ? 'bg-[#0EA5B7] text-white'
                  : 'text-sky-100/85 hover:bg-white/10 hover:text-white'
              }`}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>

      <div className="px-5 py-4 border-t border-white/10 space-y-2 text-xs">
        <div>
          <div className="font-semibold text-white truncate">{instructorName}</div>
          <div className="font-mono text-[10px] uppercase tracking-wider text-[#22D3EE]">
            {instructorRole}
          </div>
        </div>
        <div className="flex items-center gap-3 pt-1 text-[11px] text-sky-200">
          {instructorRole === 'admin' && (
            <Link href="/admin" className="hover:text-white underline">
              Admin
            </Link>
          )}
          <Link href="/" className="hover:text-white underline">
            Website
          </Link>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Mobile Header */}
      <div className="lg:hidden sticky top-0 z-30 flex items-center justify-between px-4 py-3 bg-[#082F3A] text-white border-b border-[#0EA5B7]/40">
        <div>
          <div className="font-mono text-[9.5px] uppercase tracking-widest text-[#22D3EE]">
            YSM Instructor
          </div>
          <div className="text-sm font-bold leading-tight">{instructorName}</div>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen((v) => !v)}
          aria-expanded={mobileOpen}
          aria-label="Toggle instructor menu"
          className="px-3 py-1.5 rounded-lg border border-white/25 text-xs font-semibold cursor-pointer"
        >
          {mobileOpen ? 'Close' : 'Menu'}
        </button>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div
          className="lg:hidden fixed inset-0 z-40 bg-[#082F3A]/60"
          onClick={() => setMobileOpen(false)}
        >
          <div className="w-64 max-w-[80vw] h-full" onClick={(e) => e.stopPropagation()}>
            {navContent}
          </div>
        </div>
      )}

      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 min-h-screen border-r border-[#062C3C]">
        {navContent}
      </aside>
    </>
  );
}
