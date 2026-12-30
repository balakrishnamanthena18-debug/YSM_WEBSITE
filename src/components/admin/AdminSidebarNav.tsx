'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

interface AdminSidebarNavProps {
  isAdmin: boolean;
  userName: string;
  userEmail: string;
  logoutAction: () => Promise<void>;
}

interface NavItem {
  label: string;
  href: string;
  exact?: boolean;
  adminOnly?: boolean;
  externalArrow?: boolean;
  icon: React.ReactNode;
}

interface NavGroup {
  title: string;
  adminOnly?: boolean;
  items: NavItem[];
}

function NavIcon({ d }: { d: string }) {
  return (
    <svg
      className="w-4 h-4 text-[#5BC4CC] shrink-0"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
}

const NAV_GROUPS: NavGroup[] = [
  {
    title: 'Overview',
    adminOnly: true,
    items: [
      {
        label: 'Dashboard',
        href: '/admin',
        exact: true,
        adminOnly: true,
        icon: <NavIcon d="M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z" />,
      },
    ],
  },
  {
    title: 'Operations',
    items: [
      {
        label: 'Course Management',
        href: '/admin/courses',
        icon: <NavIcon d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />,
      },
      {
        label: 'Categories & Programs',
        href: '/admin/categories',
        adminOnly: true,
        icon: <NavIcon d="M4 6h16M4 12h16M4 18h10" />,
      },
      {
        label: 'Instructor Management',
        href: '/admin/instructors',
        icon: <NavIcon d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z" />,
      },
      {
        label: 'Student Management',
        href: '/admin/students',
        adminOnly: true,
        icon: <NavIcon d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />,
      },
      {
        label: 'Student Engagement',
        href: '/admin/student-engagement',
        adminOnly: true,
        icon: <NavIcon d="M22 12h-4l-3 9L9 3l-3 9H2" />,
      },
      {
        label: 'Enrollments & Access',
        href: '/admin/enrollments',
        adminOnly: true,
        icon: <NavIcon d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3" />,
      },
    ],
  },
  {
    title: 'Commerce',
    adminOnly: true,
    items: [
      {
        label: 'Orders',
        href: '/admin/orders',
        adminOnly: true,
        icon: <NavIcon d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4zM3 6h18M16 10a4 4 0 0 1-8 0" />,
      },
      {
        label: 'Payments & Transactions',
        href: '/admin/payments',
        adminOnly: true,
        icon: <NavIcon d="M2 7h20v10H2zM2 10h20" />,
      },
      {
        label: 'Coupons & Discounts',
        href: '/admin/coupons',
        adminOnly: true,
        icon: <NavIcon d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82zM7 7h.01" />,
      },
      {
        label: 'Refunds',
        href: '/admin/refunds',
        adminOnly: true,
        icon: <NavIcon d="M3 10h10a5 5 0 0 1 0 10H9M3 10l4-4M3 10l4 4" />,
      },
    ],
  },
  {
    title: 'Academic Management',
    items: [
      {
        label: 'Learning Materials',
        href: '/admin/materials',
        icon: <NavIcon d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M16 13H8M16 17H8" />,
      },
      {
        label: 'Assignments & Assessments',
        href: '/admin/assessments',
        icon: <NavIcon d="M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />,
      },
      {
        label: 'Certificates',
        href: '/admin/certificates',
        adminOnly: true,
        icon: <NavIcon d="M12 15a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM8.21 13.89L7 23l5-3 5 3-1.21-9.12" />,
      },
      {
        label: 'Student Progress',
        href: '/admin/progress',
        icon: <NavIcon d="M18 20V10M12 20V4M6 20v-6" />,
      },
      {
        label: 'Placement Management',
        href: '/admin/placements',
        adminOnly: true,
        icon: <NavIcon d="M20 7H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2zM16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2" />,
      },
    ],
  },
  {
    title: 'Communication',
    adminOnly: true,
    items: [
      {
        label: 'Announcements',
        href: '/admin/announcements',
        adminOnly: true,
        icon: <NavIcon d="M3 11l18-5v12L3 13v-2zM11.6 16.8a3 3 0 1 1-5.8-1.6" />,
      },
      {
        label: 'Email Notifications',
        href: '/admin/notifications',
        adminOnly: true,
        icon: <NavIcon d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2zM22 6l-10 7L2 6" />,
      },
      {
        label: 'Contact Enquiries',
        href: '/admin/enquiries',
        adminOnly: true,
        icon: <NavIcon d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />,
      },
    ],
  },
  {
    title: 'Reports & Configuration',
    adminOnly: true,
    items: [
      {
        label: 'Analytics & Reports',
        href: '/admin/analytics',
        adminOnly: true,
        icon: <NavIcon d="M3 3v18h18M7 16l4-4 4 4 5-6" />,
      },
      {
        label: 'Faculty & Roles',
        href: '/admin/roles',
        adminOnly: true,
        icon: <NavIcon d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />,
      },
      {
        label: 'Website Content',
        href: '/admin/content',
        adminOnly: true,
        icon: <NavIcon d="M3 5h18v14H3zM3 10h18" />,
      },
      {
        label: 'System Settings',
        href: '/admin/settings',
        adminOnly: true,
        icon: <NavIcon d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />,
      },
    ],
  },
  {
    title: 'Portals',
    items: [
      {
        label: 'Student Learning View',
        href: '/learning',
        externalArrow: true,
        icon: <NavIcon d="M12 14l9-5-9-5-9 5 9 5zM6 12v5c3 3 9 3 12 0v-5" />,
      },
      {
        label: 'Public Course Catalog',
        href: '/courses',
        externalArrow: true,
        icon: <NavIcon d="M21 12a9 9 0 0 1-9 9m9-9a9 9 0 0 0-9-9m9 9H3m9 9a9 9 0 0 1-9-9m9 9c1.66 0 3-4.03 3-9s-1.34-9-3-9m0 18c-1.66 0-3-4.03-3-9s1.34-9 3-9" />,
      },
    ],
  },
];

export function AdminSidebarNav({
  isAdmin,
  userName,
  userEmail,
  logoutAction,
}: AdminSidebarNavProps) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  const isActive = (href: string, exact = false) => {
    if (exact) return pathname === href;
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  const linkClass = (active: boolean) =>
    `flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg transition-colors ${
      active
        ? 'bg-[#176B68]/40 text-white border border-[#5BC4CC]/35'
        : 'text-white/80 hover:bg-white/10 hover:text-white border border-transparent'
    }`;

  const closeMobile = () => setMobileOpen(false);

  return (
    <aside className="w-full lg:w-64 lg:sticky lg:top-0 lg:h-screen bg-[#081716] text-white flex flex-col shrink-0 border-b lg:border-b-0 lg:border-r border-white/10">
      {/* Brand Header + Mobile Drawer Toggle */}
      <div className="p-4 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
        <Link href="/" className="inline-flex items-center gap-2" onClick={closeMobile}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/images/logo/ysm-brand-logo.webp"
            alt="YSM Infotech"
            className="h-7 w-auto brightness-0 invert object-contain"
          />
        </Link>
        <div className="flex items-center gap-2 shrink-0">
          <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-amber-300 bg-amber-500/20 px-2 py-0.5 rounded border border-amber-500/30 whitespace-nowrap shrink-0">
            {isAdmin ? 'Super Admin' : 'Instructor'}
          </span>
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            className="lg:hidden p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 transition-colors"
            aria-expanded={mobileOpen}
            aria-label="Toggle admin navigation"
          >
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              {mobileOpen ? (
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              ) : (
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
              )}
            </svg>
          </button>
        </div>
      </div>

      {/* Navigation Links (Always visible on desktop, collapsible on mobile) */}
      <div className={`${mobileOpen ? 'flex' : 'hidden'} lg:flex flex-col flex-1 min-h-0`}>
        <nav
          aria-label="Admin Navigation"
          className="p-3 space-y-3.5 flex-1 text-xs font-medium overflow-y-auto"
        >
          {NAV_GROUPS.filter((g) => !g.adminOnly || isAdmin).map((group) => {
            const visibleItems = group.items.filter((item) => !item.adminOnly || isAdmin);
            if (!visibleItems.length) return null;

            return (
              <div key={group.title} className={group.title === 'Portals' ? 'pt-2 border-t border-white/10' : ''}>
                <span className="text-[10px] font-mono uppercase tracking-wider text-white/45 px-3 block mb-1 font-bold">
                  {group.title}
                </span>
                <div className="space-y-0.5">
                  {visibleItems.map((item) => {
                    const active = !item.externalArrow && isActive(item.href, item.exact);
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={closeMobile}
                        className={linkClass(active)}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          {item.icon}
                          <span className="truncate">{item.label}</span>
                        </span>
                        {item.externalArrow && (
                          <span className="text-[#5BC4CC] shrink-0">&rarr;</span>
                        )}
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        {/* User Info & Logout Footer */}
        <div className="p-3.5 bg-[#051110] border-t border-white/10 flex items-center justify-between text-xs shrink-0 gap-2">
          <div className="min-w-0">
            <span className="font-bold text-white block truncate">{userName}</span>
            <span className="text-[10.5px] text-white/50 block truncate">{userEmail}</span>
          </div>
          <form action={logoutAction} className="shrink-0">
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-white/75 hover:text-white hover:bg-white/10 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              title="Sign out"
            >
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <polyline points="16 17 21 12 16 7" />
                <line x1="21" y1="12" x2="9" y2="12" />
              </svg>
              <span>Sign Out</span>
            </button>
          </form>
        </div>
      </div>
    </aside>
  );
}
