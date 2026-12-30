'use client';

import React, { useState, useRef, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Container } from './ui/Container';
import { CourseCard } from './CourseCard';
import {
  PROGRAM_CATEGORIES,
  ALL_12_COURSES,
  ProgramCategorySlug,
  getCoursesByCategory,
} from '@/data/programs';

export function ProgramsSection() {
  const router = useRouter();
  const [selectedCategory, setSelectedCategory] =
    useState<ProgramCategorySlug>('all');
  const [isExpanded, setIsExpanded] = useState(false);
  const [hasScrolledIntoView, setHasScrolledIntoView] = useState(false);

  const coursesGridRef = useRef<HTMLDivElement>(null);

  // Filter courses based on active category
  const displayedCourses = getCoursesByCategory(selectedCategory);
  const visibleCourses = isExpanded
    ? displayedCourses
    : displayedCourses.slice(0, 8);
  const activeCategoryMeta = PROGRAM_CATEGORIES.find(
    (c) => c.id === selectedCategory
  );

  // Trigger smooth card reveal once the catalog enters the viewport
  useEffect(() => {
    if (!coursesGridRef.current) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const [entry] = entries;
        if (entry.isIntersecting) {
          setHasScrolledIntoView(true);
          observer.disconnect();
        }
      },
      { threshold: 0.1 }
    );

    observer.observe(coursesGridRef.current);

    return () => observer.disconnect();
  }, []);

  // Listen for external course triggers (e.g. from navbar dropdown or URL params)
  useEffect(() => {
    const handleOpenCourse = (e: Event) => {
      const customEvent = e as CustomEvent<{ slug?: string; id?: string }>;
      const { slug, id } = customEvent.detail || {};
      const target = ALL_12_COURSES.find(
        (c) => c.slug === slug || c.id === id || c.slug === id
      );
      if (target) {
        router.push(`/courses/${target.slug}`);
      }
    };

    window.addEventListener('ysm:open-course', handleOpenCourse);

    // Also check URL parameters and hash on load: immediately redirect to the dedicated page
    const checkUrl = () => {
      if (typeof window === 'undefined') return;
      const params = new URLSearchParams(window.location.search);
      const courseParam = params.get('course');
      const hash = window.location.hash.replace('#', '');
      const candidate =
        courseParam ||
        (hash.startsWith('course-') ? hash.replace('course-', '') : null);

      if (candidate) {
        const target = ALL_12_COURSES.find(
          (c) => c.slug === candidate || c.id === candidate
        );
        if (target) {
          router.replace(`/courses/${target.slug}`);
        }
      }
    };

    checkUrl();
    window.addEventListener('hashchange', checkUrl);

    return () => {
      window.removeEventListener('ysm:open-course', handleOpenCourse);
      window.removeEventListener('hashchange', checkUrl);
    };
  }, [router]);

  // Toggle "View All Programs" / "Show Less" without resetting category filter
  const handleToggleExpand = () => {
    if (isExpanded) {
      setIsExpanded(false);
      if (coursesGridRef.current) {
        coursesGridRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    } else {
      setIsExpanded(true);
    }
  };

  return (
    <section
      id="programs"
      className="relative pt-14 sm:pt-16 md:pt-20 pb-20 sm:pb-24 bg-[#F3F8FA] border-b border-[#D7E7ED]"
      aria-labelledby="course-explorer-heading"
    >
      {/* Anchors for #courses links */}
      <div id="courses" className="absolute -top-24" aria-hidden="true" />

      <Container>
        {/* =========================================================================
            1. EDITORIAL SECTION HEADER + ILLUSTRATION
            ========================================================================= */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          <div className="lg:col-span-7 flex flex-col items-start text-left space-y-5">
            <div className="inline-flex items-center gap-3">
              <span className="h-[2px] w-7 rounded-full bg-[#0EA5B7]" aria-hidden="true" />
              <span className="text-[11.5px] font-bold uppercase tracking-[0.16em] text-[#094860]">
                Programs &amp; Certifications
              </span>
            </div>

            <h2
              id="course-explorer-heading"
              className="text-[30px] sm:text-[38px] md:text-[42px] lg:text-[44px] font-bold tracking-[-0.025em] text-[#082734] leading-[1.1] max-w-[620px] text-balance"
            >
              Specialized tracks in{' '}
              <span className="text-[#094860]">Data, AI,</span> and{' '}
              <span className="text-[#094860]">Cloud Engineering.</span>
            </h2>

            <p className="text-[15.5px] sm:text-[16.5px] leading-[1.7] text-[#4C6670] font-normal max-w-[540px]">
              Choose a structured live cohort or self-paced e-learning track. Every program includes practical lab manuals and direct instructor guidance.
            </p>

            {/* Restrained editorial metadata strip */}
            <div className="pt-4 mt-1 border-t border-[#D7E7ED] w-full max-w-[540px] grid grid-cols-3 gap-4 sm:gap-6">
              <div>
                <div className="text-[20px] sm:text-[22px] font-bold tracking-tight text-[#082734] leading-none">
                  13
                </div>
                <div className="mt-1.5 text-[11.5px] sm:text-[12px] font-medium text-[#556D76] leading-snug">
                  Approved Tracks
                </div>
              </div>
              <div className="border-l border-[#D7E7ED] pl-4 sm:pl-6">
                <div className="text-[20px] sm:text-[22px] font-bold tracking-tight text-[#082734] leading-none">
                  2 Modes
                </div>
                <div className="mt-1.5 text-[11.5px] sm:text-[12px] font-medium text-[#556D76] leading-snug">
                  Live &amp; E-Learning
                </div>
              </div>
              <div className="border-l border-[#D7E7ED] pl-4 sm:pl-6">
                <div className="text-[20px] sm:text-[22px] font-bold tracking-tight text-[#082734] leading-none">
                  ISO
                </div>
                <div className="mt-1.5 text-[11.5px] sm:text-[12px] font-medium text-[#556D76] leading-snug">
                  9001:2015 Certified
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 flex justify-center lg:justify-end">
            <div className="w-full max-w-[300px] sm:max-w-[330px] lg:max-w-[340px] xl:max-w-[360px]">
              <div className="relative rounded-2xl overflow-hidden border border-[#094860]/15 bg-[#062C3C] shadow-[0_20px_50px_-12px_rgba(6,44,60,0.28)] ring-1 ring-[#22D3EE]/15">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/images/hero/data-engineering-lab-dashboard.webp"
                  alt="YSM Infotech Data Engineering Lab Dashboard"
                  width={1199}
                  height={1312}
                  className="w-full h-auto block object-contain"
                />
              </div>
            </div>
          </div>
        </div>

        {/* =========================================================================
            2. CATEGORY NAVIGATION
            ========================================================================= */}
        <div ref={coursesGridRef} className="scroll-mt-24 mt-12 sm:mt-14 md:mt-16 mb-10 sm:mb-12">

          {/* Subtle transition divider with domain badge */}
          <div className="flex items-center justify-between gap-4 mb-5 pb-3 border-b border-slate-200/85">
            <div className="flex items-center gap-2">
              <span className="text-xs uppercase tracking-wider font-semibold text-[#062C3C]/70">
                Explore by Domain
              </span>
            </div>
            <div className="text-xs font-medium text-[#094860]">
              {isExpanded || displayedCourses.length <= 4 ? (
                <span>Showing all {displayedCourses.length} programs</span>
              ) : (
                <>
                  <span className="sm:hidden">
                    Showing {Math.min(4, displayedCourses.length)} of {displayedCourses.length} programs
                  </span>
                  <span className="hidden sm:inline">
                    {displayedCourses.length <= 8
                      ? `Showing all ${displayedCourses.length} programs`
                      : `Showing 8 of ${displayedCourses.length} programs`}
                  </span>
                </>
              )}
            </div>
          </div>

          <nav
            className="flex items-center gap-2 sm:gap-2.5 overflow-x-auto pb-2 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            aria-label="Filter courses by category"
            role="tablist"
          >
            {PROGRAM_CATEGORIES.map((cat) => {
              const isActive = selectedCategory === cat.id;
              const count =
                cat.id === 'all'
                  ? ALL_12_COURSES.length
                  : ALL_12_COURSES.filter((c) => c.categories.includes(cat.id)).length;

              return (
                <button
                  key={cat.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  aria-controls="course-collection-grid"
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-[13px] font-semibold whitespace-nowrap transition-colors cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#094860]/40 ${isActive
                    ? 'bg-[#094860] text-white border border-[#094860] shadow-xs'
                    : 'bg-white hover:bg-[#E5F2F4]/60 text-[#123B49] hover:text-[#094860] border border-[#D7E7ED]'
                    }`}
                >
                  <span>{cat.label}</span>
                  <span
                    className={`inline-flex items-center justify-center px-1.5 py-0.5 rounded text-[10.5px] font-mono ${isActive
                      ? 'bg-[#073649] text-white'
                      : 'bg-white text-[#4C6670]'
                      }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Category Description Banner when filtered */}
        {selectedCategory !== 'all' && activeCategoryMeta && (
          <div className="mb-8 p-4 rounded-lg bg-[#F2F8FA] border border-[#D7E7ED] flex items-center justify-between gap-4 flex-wrap">
            <p className="text-xs sm:text-sm text-[#082734] font-medium">
              {activeCategoryMeta.description}
            </p>
            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              className="text-xs font-semibold text-[#094860] hover:underline cursor-pointer"
            >
              Reset to All Programs &times;
            </button>
          </div>
        )}

        {/* =========================================================================
            3. COURSE COLLECTION — FOUR-COLUMN DESKTOP GRID (12 COURSES)
            Reveals with staggered upward transition and micro-interactions
            ========================================================================= */}
        <div
          id="course-collection-grid"
          role="tabpanel"
          key={selectedCategory}
          className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5 lg:gap-6 items-stretch transition-opacity duration-700 motion-reduce:opacity-100 ${hasScrolledIntoView ? 'opacity-100' : 'opacity-0'
            }`}
        >
          {visibleCourses.map((course, idx) => (
            <div
              key={course.id}
              className={!isExpanded && idx >= 4 ? 'hidden sm:flex' : 'flex'}
            >
              <CourseCard course={course} index={idx} />
            </div>
          ))}
        </div>

        {/* =========================================================================
            4. BOTTOM NAVIGATION: Centered "View All Programs" / "Show Less" Button
            ========================================================================= */}
        {(displayedCourses.length > 4) && (
          <div
            className={`mt-14 sm:mt-16 text-center flex-col items-center justify-center gap-3 ${displayedCourses.length <= 8 && !isExpanded ? 'flex sm:hidden' : 'flex'
              }`}
          >
            <button
              type="button"
              onClick={handleToggleExpand}
              className="group inline-flex items-center justify-center gap-3 px-8 sm:px-10 py-3.5 sm:py-4 rounded-full bg-white text-[#094860] border-2 border-[#094860] hover:bg-[#094860] hover:text-white transition-all duration-200 font-semibold text-sm sm:text-[15px] tracking-wide shadow-sm hover:shadow-lg hover:shadow-[#094860]/15 cursor-pointer active:scale-[0.98]"
            >
              <span>{isExpanded ? 'Show Less' : 'View All Programs'}</span>
              <svg
                className={`w-4 h-4 text-[#094860] group-hover:text-white transition-transform duration-200 ${isExpanded ? '-rotate-90' : 'group-hover:translate-x-1'
                  }`}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M5 12h14" />
                <path d="m12 5 7 7-7 7" />
              </svg>
            </button>

            <span className="text-xs font-mono text-[#4A5A5A]">
              {isExpanded || displayedCourses.length <= 4 ? (
                <span>Showing all {displayedCourses.length} programs</span>
              ) : (
                <>
                  <span className="sm:hidden">
                    Showing {Math.min(4, displayedCourses.length)} of {displayedCourses.length} programs
                  </span>
                  <span className="hidden sm:inline">
                    {displayedCourses.length <= 8
                      ? `Showing all ${displayedCourses.length} programs`
                      : `Showing 8 of ${displayedCourses.length} programs`}
                  </span>
                </>
              )}{' '}
              &bull; ISO 9001:2015 Certified
            </span>
          </div>
        )}
      </Container>
    </section>
  );
}
