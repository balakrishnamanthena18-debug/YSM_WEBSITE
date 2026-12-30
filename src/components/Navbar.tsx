'use client';

import React, { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Container } from './ui/Container';
import { ALL_12_COURSES } from '@/data/programs';
import { CourseTechIcon } from './CourseTechIcon';
import { useCart } from '@/context/CartContext';
import { CartDrawer } from './cart/CartDrawer';
import { logoutAction } from '@/app/actions/auth';

interface NavSessionUser {
  name: string;
  email: string;
  role: 'student' | 'instructor' | 'admin' | 'guest';
}

export function Navbar() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [coursesDropdownOpen, setCoursesDropdownOpen] = useState(false);
  const [mobileCoursesOpen, setMobileCoursesOpen] = useState(false);
  const [cartDrawerOpen, setCartDrawerOpen] = useState(false);
  const [authUser, setAuthUser] = useState<NavSessionUser | null>(null);

  const { cartCount } = useCart();

  const dropdownRef = useRef<HTMLDivElement>(null);
  const hoverTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const pathname = usePathname();

  const isAbout = pathname === '/about';
  const isHome = pathname === '/' || pathname === '';
  const isELearning = pathname === '/e-learning' || pathname === '/elearning';
  const isContact = pathname === '/contact';

  useEffect(() => {
    let cancelled = false;
    fetch('/api/auth/session', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data?.authenticated && data?.user) {
          setAuthUser(data.user);
        } else if (!cancelled) {
          setAuthUser(null);
        }
      })
      .catch(() => {
        if (!cancelled) setAuthUser(null);
      });
    return () => {
      cancelled = true;
    };
  }, [pathname]);

  // Close desktop dropdown on outside click or Escape
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setCoursesDropdownOpen(false);
      }
    };

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCoursesDropdownOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
      if (hoverTimeoutRef.current) clearTimeout(hoverTimeoutRef.current);
    };
  }, []);

  // Smooth hover handlers with small debounce to prevent glitchy closing
  const handleMouseEnter = () => {
    if (hoverTimeoutRef.current) clearTimeout(hoverTimeoutRef.current);
    setCoursesDropdownOpen(true);
  };

  const handleMouseLeave = () => {
    hoverTimeoutRef.current = setTimeout(() => {
      setCoursesDropdownOpen(false);
    }, 180);
  };

  return (
    <header className="relative z-50 w-full">
      {/* Main Navigation Bar */}

      {/* -------------------------------------------------------------
          PRIMARY STICKY NAVBAR — White, Clean, Restrained Corporate
          ------------------------------------------------------------- */}
      <div className="w-full bg-white border-b border-[#E2E8F0] transition-colors">
        <Container>
          <div className="flex items-center justify-between h-[68px] sm:h-[72px] gap-6">
            {/* LEFT: Official Brand Logo */}
            <Link
              href="/"
              className="inline-flex items-center shrink-0"
              aria-label="YSM Infotech Home"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/images/logo/ysm-brand-logo.webp"
                alt="YSM Infotech — ISO 9001:2015 Certified"
                className="h-9 sm:h-10 md:h-11 w-auto object-contain select-none pointer-events-none"
              />
            </Link>

            {/* CENTER: Navigation Links */}
            <nav
              className="hidden lg:flex items-center gap-7 lg:gap-8 text-[14px] tracking-[-0.01em] font-medium text-[#082734] whitespace-nowrap"
              aria-label="Main Navigation"
            >
              <Link
                href="/"
                className={
                  isHome
                    ? 'text-[#094860] font-bold transition-colors duration-200'
                    : 'text-[#4C6670] font-medium hover:text-[#094860] transition-colors duration-200'
                }
              >
                Home
              </Link>

              <Link
                href="/about"
                className={
                  isAbout
                    ? 'text-[#094860] font-bold transition-colors duration-200'
                    : 'text-[#4C6670] font-medium hover:text-[#094860] transition-colors duration-200'
                }
              >
                About
              </Link>

              {/* COURSES DROPDOWN TRIGGER & MEGA MENU */}
              <div
                ref={dropdownRef}
                className="relative"
                onMouseEnter={handleMouseEnter}
                onMouseLeave={handleMouseLeave}
              >
                <button
                  type="button"
                  onClick={() => setCoursesDropdownOpen((prev) => !prev)}
                  aria-expanded={coursesDropdownOpen}
                  aria-haspopup="true"
                  className={`inline-flex items-center gap-1.5 py-2 font-medium transition-colors duration-200 cursor-pointer ${
                    coursesDropdownOpen
                      ? 'text-[#094860] font-bold'
                      : 'text-[#4C6670] hover:text-[#094860]'
                  }`}
                >
                  <span>Courses</span>
                  <svg
                    className={`w-3.5 h-3.5 transition-transform duration-200 ${
                      coursesDropdownOpen ? 'rotate-180 text-[#094860]' : 'text-[#4C6670]'
                    }`}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </button>

                {/* Invisible hover bridge to prevent premature closing */}
                <div
                  className={`absolute -bottom-3 left-0 right-0 h-3 ${
                    coursesDropdownOpen ? 'block' : 'hidden'
                  }`}
                  aria-hidden="true"
                />

                {/* Desktop 12-Course Mega Dropdown Panel */}
                <div
                  className={`absolute top-full -left-48 lg:-left-64 mt-2.5 w-[760px] lg:w-[870px] max-w-[94vw] bg-white rounded-2xl border border-[#D7E7ED] shadow-[0_20px_50px_rgba(17,24,23,0.12),0_4px_16px_rgba(17,24,23,0.04)] p-6 z-50 transition-all duration-200 ${
                    coursesDropdownOpen
                      ? 'opacity-100 translate-y-0 pointer-events-auto visible'
                      : 'opacity-0 -translate-y-2 pointer-events-none invisible'
                  }`}
                  role="menu"
                  aria-label="Courses Catalog"
                >
                    {/* Top Header Bar */}
                    <div className="flex items-center justify-between pb-3.5 mb-4 border-b border-[#D7E7ED]">
                      <div className="flex items-center gap-2.5">
                        <span className="w-2 h-2 rounded-full bg-[#0EA5B7] animate-pulse" />
                        <span className="font-mono text-xs font-bold uppercase tracking-wider text-[#094860]">
                          ALL 13 SPECIALIZED TRACKS
                        </span>
                        <span className="text-xs text-[#4C6670] hidden sm:inline">
                          &bull; ISO 9001:2015 Accredited
                        </span>
                      </div>

                      <Link
                        href={isHome ? '#programs' : '/#programs'}
                        onClick={() => setCoursesDropdownOpen(false)}
                        className="group inline-flex items-center gap-1.5 text-xs font-semibold text-[#094860] hover:text-[#073649] transition-colors"
                      >
                        <span>View Full Catalog</span>
                        <svg
                          className="w-3.5 h-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="M5 12h14" />
                          <path d="m12 5 7 7-7 7" />
                        </svg>
                      </Link>
                    </div>

                    {/* 3-Column Responsive Grid of All 12 Courses */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      {ALL_12_COURSES.map((course) => (
                        <Link
                          key={course.id}
                          href={`/courses/${course.slug}`}
                          onClick={() => setCoursesDropdownOpen(false)}
                          className="flex items-center gap-3 p-2.5 rounded-xl transition-all duration-150 hover:bg-[#F2F8FA] group/item text-left cursor-pointer"
                          role="menuitem"
                        >
                          <CourseTechIcon
                            type={course.iconType}
                            accent={course.accent}
                            size="sm"
                            showGlow={false}
                            className="shrink-0 transition-transform duration-150 group-hover/item:scale-105"
                          />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5 mb-0.5">
                              <span className="font-mono text-[10px] font-semibold text-[#4C6670] uppercase tracking-wider">
                                Track {course.number}
                              </span>
                              <span className="text-[9.5px] font-semibold px-1.5 py-0.5 bg-[#F2F8FA] text-[#094860] rounded group-hover/item:bg-white truncate max-w-[120px]">
                                {course.category}
                              </span>
                            </div>
                            <div className="text-[13.5px] font-bold text-[#082734] group-hover/item:text-[#094860] transition-colors truncate">
                              {course.title}
                            </div>
                          </div>
                        </Link>
                      ))}
                    </div>

                    {/* Bottom Guidance Strip */}
                    <div className="mt-4 pt-3.5 border-t border-[#D7E7ED] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs bg-[#F2F8FA] -mx-6 -mb-6 px-6 py-3 rounded-b-2xl">
                      <div className="flex items-center gap-2 text-[#4C6670]">
                        <span className="font-medium text-[#082734]">Need personalized advice?</span>
                        <span className="text-[#D7E7ED] hidden sm:inline">&bull;</span>
                        <span className="hidden sm:inline">Connect with our senior academic mentors</span>
                      </div>
                      <a
                        href="https://wa.me/917997791456?text=Hi%20YSM%20Infotech%2C%20I%20would%20like%20guidance%20on%20choosing%20the%20right%20training%20program."
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 font-bold text-[#094860] hover:text-[#073649] transition-colors"
                      >
                        <span>Chat on WhatsApp</span>
                        <svg
                          className="w-3.5 h-3.5"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="M5 12h14" />
                          <path d="m12 5 7 7-7 7" />
                        </svg>
                      </a>
                    </div>
                  </div>
              </div>

              <Link
                href="/e-learning"
                className={
                  isELearning
                    ? 'text-[#094860] font-bold transition-colors duration-200'
                    : 'text-[#4C6670] font-medium hover:text-[#094860] transition-colors duration-200'
                }
              >
                E-Learning
              </Link>

              <Link
                href="/contact"
                className={
                  isContact
                    ? 'text-[#094860] font-bold transition-colors duration-200'
                    : 'text-[#4C6670] font-medium hover:text-[#094860] transition-colors duration-200'
                }
              >
                Contact
              </Link>
            </nav>

            {/* RIGHT: Cart, My Learning & Sign In (No competing CTA buttons) */}
            <div className="hidden lg:flex items-center gap-2 lg:gap-3 shrink-0 whitespace-nowrap">
              {/* Shopping Cart Button */}
              <button
                type="button"
                onClick={() => setCartDrawerOpen(true)}
                className="relative p-2 rounded-md text-[#4C6670] hover:text-[#094860] hover:bg-[#FAF8F4] transition-colors cursor-pointer"
                aria-label={`View shopping cart with ${cartCount} items`}
              >
                <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="9" cy="21" r="1" />
                  <circle cx="20" cy="21" r="1" />
                  <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
                </svg>
                {cartCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 w-4.5 h-4.5 rounded-full bg-[#094860] text-white text-[10px] font-bold flex items-center justify-center">
                    {cartCount}
                  </span>
                )}
              </button>

              <span className="h-4 w-px bg-[#D7E7ED]" aria-hidden="true" />

              {authUser ? (
                <>
                  <Link
                    href={authUser.role === 'admin' ? '/admin' : authUser.role === 'instructor' ? '/instructor' : '/learning'}
                    className="inline-flex items-center gap-2 text-[13.5px] font-semibold text-[#082734] hover:text-[#094860] px-2.5 py-1.5 rounded-md transition-colors"
                  >
                    <span className="w-6 h-6 rounded-full bg-[#082734] text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                      {authUser.name.charAt(0).toUpperCase()}
                    </span>
                    <span className="max-w-[130px] truncate">{authUser.name}</span>
                  </Link>

                  <form action={logoutAction}>
                    <button
                      type="submit"
                      className="inline-flex items-center justify-center h-[38px] px-3.5 rounded-md border border-[#E2E8F0] hover:border-[#082734]/30 bg-white hover:bg-[#F2F8FA] text-[#64748B] hover:text-[#082734] text-[13px] font-semibold transition-colors cursor-pointer"
                    >
                      Sign Out
                    </button>
                  </form>
                </>
              ) : (
                <>
                  {/* My Learning Link */}
                  <Link
                    href="/learning"
                    className="inline-flex items-center text-[13.5px] font-medium text-[#4C6670] hover:text-[#094860] px-2.5 py-1.5 rounded-md transition-colors"
                  >
                    My Learning
                  </Link>

                  {/* Login / Portal Link */}
                  <Link
                    href="/login"
                    className="inline-flex items-center justify-center h-[38px] px-4 rounded-md border border-[#094860]/35 hover:border-[#094860] bg-white hover:bg-[#F2F8FA] text-[#094860] text-[13.5px] font-semibold transition-colors"
                  >
                    Sign In
                  </Link>
                </>
              )}
            </div>

            {/* Mobile / Tablet Hamburger Toggle Button */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="lg:hidden p-2 rounded-lg text-[#082734] hover:bg-[#F2F8FA] focus-visible:outline-none"
              aria-expanded={mobileMenuOpen}
              aria-label="Toggle navigation menu"
            >
              <svg
                className="w-6 h-6"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                {mobileMenuOpen ? (
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M6 18L18 6M6 6l12 12"
                  />
                ) : (
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M4 6h16M4 12h16M4 18h16"
                  />
                )}
              </svg>
            </button>
          </div>

          {/* Mobile / Tablet Dropdown Panel */}
          {mobileMenuOpen && (
            <div className="lg:hidden pt-3 pb-6 border-t border-[#D7E7ED] bg-white rounded-xl p-4 mt-2 shadow-xl border animate-hero-fade">
              <nav className="flex flex-col gap-2 font-medium text-base text-[#082734]">
                <Link
                  href="/"
                  onClick={() => setMobileMenuOpen(false)}
                  className={`py-2 px-3 rounded-lg font-semibold ${
                    isHome ? 'bg-[#F2F8FA] text-[#094860]' : 'text-[#082734] hover:bg-[#F2F8FA]'
                  }`}
                >
                  Home
                </Link>

                <Link
                  href="/about"
                  onClick={() => setMobileMenuOpen(false)}
                  className={`py-2 px-3 rounded-lg font-semibold ${
                    isAbout ? 'bg-[#F2F8FA] text-[#094860]' : 'text-[#082734] hover:bg-[#F2F8FA]'
                  }`}
                >
                  About
                </Link>

                {/* Mobile Courses Accordion (All 13 Programs) */}
                <div className="border-y border-[#D7E7ED]/80 py-1 my-1">
                  <button
                    type="button"
                    onClick={() => setMobileCoursesOpen((prev) => !prev)}
                    className="w-full flex items-center justify-between py-2 px-3 rounded-lg hover:bg-[#F2F8FA] text-[#082734] font-semibold"
                  >
                    <span className="flex items-center gap-2">
                      <span>Courses</span>
                      <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-[#0EA5B7]/15 text-[#094860] border border-[#0EA5B7]/30">
                        13 Tracks
                      </span>
                    </span>
                    <svg
                      className={`w-4 h-4 transition-transform duration-200 text-[#4C6670] ${
                        mobileCoursesOpen ? 'rotate-180 text-[#094860]' : ''
                      }`}
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                  </button>

                  {mobileCoursesOpen && (
                    <div className="pl-1 pr-1 pt-2 pb-1 space-y-1 max-h-[340px] overflow-y-auto">
                      {ALL_12_COURSES.map((course) => (
                        <Link
                          key={course.id}
                          href={`/courses/${course.slug}`}
                          onClick={() => {
                            setMobileMenuOpen(false);
                            setMobileCoursesOpen(false);
                          }}
                          className="w-full flex items-center gap-3 p-2 rounded-lg hover:bg-[#F2F8FA] text-left transition-colors"
                        >
                          <CourseTechIcon
                            type={course.iconType}
                            accent={course.accent}
                            size="sm"
                            showGlow={false}
                            className="shrink-0 scale-90"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-[9.5px] text-[#4C6670] font-semibold">
                                {course.number}
                              </span>
                              <span className="text-xs font-bold text-[#082734] truncate">
                                {course.title}
                              </span>
                            </div>
                            <span className="text-[10.5px] text-[#4C6670] block truncate">
                              {course.category}
                            </span>
                          </div>
                        </Link>
                      ))}

                      <div className="pt-2 px-2">
                        <Link
                          href={isHome ? '#programs' : '/#programs'}
                          onClick={() => setMobileMenuOpen(false)}
                          className="block text-center py-2 text-xs font-semibold text-[#094860] bg-[#F2F8FA] rounded-lg border border-[#D7E7ED]"
                        >
                          View Full 13-Track Catalog &rarr;
                        </Link>
                      </div>
                    </div>
                  )}
                </div>

                <Link
                  href="/e-learning"
                  onClick={() => setMobileMenuOpen(false)}
                  className={`py-2 px-3 rounded-lg hover:bg-[#F2F8FA] transition-colors ${
                    isELearning ? 'text-[#094860] font-bold bg-[#F2F8FA]' : 'text-[#4C6670]'
                  }`}
                >
                  E-Learning
                </Link>

                <Link
                  href="/contact"
                  onClick={() => setMobileMenuOpen(false)}
                  className={`py-2 px-3 rounded-lg hover:bg-[#F2F8FA] transition-colors ${
                    isContact ? 'text-[#094860] font-bold bg-[#F2F8FA]' : 'text-[#4C6670]'
                  }`}
                >
                  Contact
                </Link>

                <div className="pt-2 pb-1 border-t border-[#D7E7ED] flex items-center justify-between px-3">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setCartDrawerOpen(true);
                    }}
                    className="flex items-center gap-2 text-xs font-bold text-[#094860]"
                  >
                    <span>Shopping Cart</span>
                    {cartCount > 0 && (
                      <span className="w-5 h-5 rounded-full bg-[#0EA5B7] text-[#062C3C] text-[10px] font-bold flex items-center justify-center">
                        {cartCount}
                      </span>
                    )}
                  </button>
                  <Link
                    href="/learning"
                    onClick={() => setMobileMenuOpen(false)}
                    className="text-xs font-bold text-[#4C6670]"
                  >
                    My Learning
                  </Link>
                </div>

                <div className="pt-1 flex gap-2">
                  {authUser ? (
                    <>
                      <Link
                        href={authUser.role === 'admin' ? '/admin' : authUser.role === 'instructor' ? '/instructor' : '/learning'}
                        onClick={() => setMobileMenuOpen(false)}
                        className="flex-1 flex items-center justify-center py-2.5 rounded-lg bg-[#082734] text-xs font-bold text-white"
                      >
                        {authUser.name}
                      </Link>
                      <form action={logoutAction} className="flex-1">
                        <button
                          type="submit"
                          className="w-full flex items-center justify-center py-2.5 rounded-lg border border-[#E2E8F0] text-xs font-bold text-[#64748B] cursor-pointer"
                        >
                          Sign Out
                        </button>
                      </form>
                    </>
                  ) : (
                    <>
                      <Link
                        href="/login"
                        onClick={() => setMobileMenuOpen(false)}
                        className="flex-1 flex items-center justify-center py-2.5 rounded-lg border border-[#094860] text-xs font-bold text-[#094860]"
                      >
                        Sign In
                      </Link>
                      <Link
                        href="/courses"
                        onClick={() => setMobileMenuOpen(false)}
                        className="flex-1 flex items-center justify-center py-2.5 rounded-lg bg-[#094860] text-xs font-bold text-white"
                      >
                        Catalog
                      </Link>
                    </>
                  )}
                </div>
              </nav>
            </div>
          )}
        </Container>
      </div>

      {/* Slide-Over Shopping Cart Drawer */}
      <CartDrawer isOpen={cartDrawerOpen} onClose={() => setCartDrawerOpen(false)} />
    </header>
  );
}