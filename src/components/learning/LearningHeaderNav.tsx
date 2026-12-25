'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const NAV_ITEMS = [
  { href: '/learning', label: 'Dashboard', exact: true },
  { href: '/learning/my-courses', label: 'My Courses', exact: false },
  { href: '/learning/bookmarks', label: 'Bookmarks', exact: false },
  { href: '/learning/certificates', label: 'Certificates', exact: false },
  { href: '/learning/orders', label: 'Orders & Payments', exact: false },
];

export function LearningHeaderNav() {
  const pathname = usePathname();

  return (
    <nav className="hidden md:flex items-center gap-1 text-xs font-semibold">
      {NAV_ITEMS.map((item) => {
        const isActive = item.exact
          ? pathname === item.href
          : pathname.startsWith(item.href);

        return (
          <Link
            key={item.href}
            href={item.href}
            className={`px-3 py-2 rounded-lg transition-colors ${
              isActive
                ? 'text-[#1769AA] bg-[#EFF6FF]'
                : 'text-[#102B46] hover:text-[#1769AA] hover:bg-[#F1F5F9]'
            }`}
          >
            {item.label}
          </Link>
        );
      })}
      <Link
        href="/courses"
        className="px-3 py-2 rounded-lg text-[#168C83] hover:text-[#102B46] hover:bg-[#F1F5F9] transition-colors"
      >
        Course Catalog &rarr;
      </Link>
    </nav>
  );
}
