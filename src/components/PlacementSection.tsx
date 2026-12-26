'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { Container } from './ui/Container';
import type { PublicPlacementProfile } from '@/lib/placements/placement-queries';

interface PlacementSectionProps {
  initialItems: PublicPlacementProfile[];
  initialTotal: number;
}

const AUTO_ADVANCE_MS = 5000;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function SlideImage({
  src,
  alt,
  candidateName,
}: {
  src: string;
  alt: string;
  candidateName: string;
}) {
  const [errored, setErrored] = useState(false);

  const initials = candidateName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  if (errored || !src) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-[#EAECEF] text-[#102B46]">
        <span className="text-3xl font-bold tracking-tight">{initials || 'YSM'}</span>
        <span className="mt-1 text-[11px] font-medium text-[#586765]">Verified Graduate</span>
      </div>
    );
  }

  return (
    <Image
      src={src}
      alt={alt}
      fill
      sizes="(max-width: 768px) 100vw, 440px"
      className="object-cover object-top"
      onError={() => setErrored(true)}
    />
  );
}

function CompanyLogo({ src, companyName }: { src: string | null; companyName: string }) {
  const [errored, setErrored] = useState(false);
  if (!src || errored) return null;

  return (
    <div className="relative w-5 h-5 shrink-0 rounded bg-white border border-[#E3ECEA] overflow-hidden flex items-center justify-center">
      <Image
        src={src}
        alt={companyName}
        fill
        sizes="20px"
        className="object-contain p-0.5"
        onError={() => setErrored(true)}
      />
    </div>
  );
}

export function PlacementSection({ initialItems, initialTotal }: PlacementSectionProps) {
  const [items, setItems] = useState<PublicPlacementProfile[]>(initialItems);
  const [total, setTotal] = useState<number>(initialTotal);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isHovered, setIsHovered] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [isInViewport, setIsInViewport] = useState(true);
  const [isTabVisible, setIsTabVisible] = useState(true);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const touchStartX = useRef<number | null>(null);
  const sliderRef = useRef<HTMLDivElement | null>(null);

  // Sync when server-rendered props update after admin revalidation
  useEffect(() => {
    setItems(initialItems);
    setTotal(initialTotal);
    setActiveIndex((prev) =>
      initialItems.length > 0 ? Math.min(prev, initialItems.length - 1) : 0
    );
  }, [initialItems, initialTotal]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setPrefersReducedMotion(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  // Stop timer when tab is hidden
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisChange = () => setIsTabVisible(document.visibilityState === 'visible');
    onVisChange();
    document.addEventListener('visibilitychange', onVisChange);
    return () => document.removeEventListener('visibilitychange', onVisChange);
  }, []);

  // Stop timer when carousel is scrolled out of view
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined' || !sliderRef.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) setIsInViewport(entry.isIntersecting);
      },
      { threshold: 0.15 }
    );
    observer.observe(sliderRef.current);
    return () => observer.disconnect();
  }, []);

  const count = items.length;
  const hasMultiple = count > 1;
  const hasMoreToLoad = items.length < total;
  const isPaused = isHovered || isFocused || !isInViewport || !isTabVisible;

  const goNext = useCallback(() => {
    if (count <= 1) return;
    setActiveIndex((prev) => (prev + 1) % count);
  }, [count]);

  const goPrev = useCallback(() => {
    if (count <= 1) return;
    setActiveIndex((prev) => (prev - 1 + count) % count);
  }, [count]);

  // Automatic 5-second advance; resets cleanly whenever activeIndex changes manually
  useEffect(() => {
    if (!hasMultiple || isPaused || prefersReducedMotion) return;
    const timer = window.setTimeout(() => {
      setActiveIndex((prev) => (prev + 1) % count);
    }, AUTO_ADVANCE_MS);
    return () => window.clearTimeout(timer);
  }, [hasMultiple, isPaused, prefersReducedMotion, count, activeIndex]);

  const handleLoadAll = async () => {
    if (!hasMoreToLoad || loadingMore) return;
    setLoadingMore(true);
    setError(null);
    try {
      const res = await fetch(`/api/placements?offset=${items.length}&limit=24`, {
        cache: 'no-store',
      });
      if (!res.ok) {
        throw new Error('Unable to load additional placement stories.');
      }
      const data = (await res.json()) as {
        items?: PublicPlacementProfile[];
        total?: number;
      };
      const incoming = data.items || [];
      setItems((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        const merged = [...prev];
        for (const item of incoming) {
          if (!seen.has(item.id)) merged.push(item);
        }
        return merged;
      });
      if (typeof data.total === 'number') {
        setTotal(data.total);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load placement stories.');
    } finally {
      setLoadingMore(false);
    }
  };

  const handleExploreClick = () => {
    if (sliderRef.current) {
      sliderRef.current.scrollIntoView({
        behavior: prefersReducedMotion ? 'auto' : 'smooth',
        block: 'center',
      });
    }
    if (hasMultiple) {
      goNext();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!hasMultiple) return;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      goNext();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      goPrev();
    }
  };

  const handleFocusCapture = () => {
    setIsFocused(true);
  };

  const handleBlurCapture = (e: React.FocusEvent<HTMLDivElement>) => {
    if (!sliderRef.current?.contains(e.relatedTarget as Node | null)) {
      setIsFocused(false);
    }
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (touchStartX.current === null || !hasMultiple) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
    const delta = endX - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(delta) >= 40) {
      if (delta < 0) goNext();
      else goPrev();
    }
  };

  const active = items[activeIndex] || items[0];

  return (
    <section
      id="placements"
      className="py-16 sm:py-20 bg-[#FAF8F4] border-y border-[#E3ECEA] overflow-x-hidden"
      aria-labelledby="placements-heading"
    >
      <Container>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          {/* LEFT COLUMN — Editorial Storytelling */}
          <div className="lg:col-span-6 space-y-5">
            <span className="inline-block text-[11px] font-semibold uppercase tracking-[0.18em] text-[#176B68]">
              CAREERS &amp; STUDENT SUCCESS
            </span>

            <h2
              id="placements-heading"
              className="text-3xl sm:text-[2.35rem] font-bold tracking-tight text-[#071B1C] leading-[1.14]"
            >
              Where learning becomes opportunity.
            </h2>

            <p className="text-[15.5px] text-[#475569] leading-relaxed max-w-[520px]">
              At YSM Infotech, practical training goes beyond the classroom. We help learners build
              industry-relevant skills, gain confidence and prepare for meaningful career
              opportunities.
            </p>

            <p className="text-xs sm:text-sm text-[#586765] border-l-2 border-[#176B68] pl-3.5">
              Skills built through practice. Careers shaped through opportunity.
            </p>

            <div className="pt-1 flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={handleExploreClick}
                className="inline-flex items-center gap-2 text-sm font-semibold text-[#102B46] hover:text-[#176B68] transition-colors cursor-pointer"
              >
                <span>Explore placement stories</span>
                <span aria-hidden="true">&rarr;</span>
              </button>

              {hasMoreToLoad && (
                <button
                  type="button"
                  onClick={handleLoadAll}
                  disabled={loadingMore}
                  className="px-3.5 py-1.5 rounded-lg border border-[#D4E2E0] bg-white text-xs font-semibold text-[#102B46] hover:border-[#102B46] transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {loadingMore ? 'Loading...' : `View All Placements (${total})`}
                </button>
              )}
            </div>

            {error && (
              <p className="text-xs text-red-700" role="alert">
                {error}
              </p>
            )}
          </div>

          {/* RIGHT COLUMN — Compact Editorial Student Success Card (max 440px) */}
          <div
            ref={sliderRef}
            id="placement-slider"
            tabIndex={hasMultiple ? 0 : -1}
            onMouseEnter={() => setIsHovered(true)}
            onMouseLeave={() => setIsHovered(false)}
            onFocusCapture={handleFocusCapture}
            onBlurCapture={handleBlurCapture}
            onKeyDown={handleKeyDown}
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
            className="lg:col-span-6 focus:outline-hidden"
            aria-roledescription={hasMultiple ? 'carousel' : undefined}
            aria-label="Student placement stories"
          >
            {count === 0 ? (
              <div className="max-w-[440px] w-full lg:ml-auto rounded-2xl border border-[#E3ECEA] bg-white px-7 py-10 sm:px-8 sm:py-11 shadow-xs flex flex-col justify-center">
                <div className="w-9 h-9 rounded-lg border border-[#D4E2E0] bg-[#FAF8F4] flex items-center justify-center text-[#176B68] mb-4">
                  <svg
                    className="w-4 h-4"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M12 15a7 7 0 1 0 0-14 7 7 0 0 0 0 14z" />
                    <path d="M8.21 13.89L7 23l5-3 5 3-1.21-9.12" />
                  </svg>
                </div>
                <p className="text-[15px] font-semibold text-[#071B1C] leading-snug">
                  Verified placement stories will appear here as profiles are published.
                </p>
                <p className="mt-2 text-xs sm:text-sm text-[#586765] leading-relaxed">
                  Only published graduate placements with documented candidate consent are displayed.
                </p>
              </div>
            ) : (
              <div className="max-w-[440px] w-full lg:ml-auto rounded-2xl border border-[#E3ECEA] bg-white shadow-xs overflow-hidden">
                {/* Controlled 4:3 Photograph Viewport */}
                <div className="relative overflow-hidden bg-[#EAECEF]">
                  <div
                    className={`flex ${
                      prefersReducedMotion ? '' : 'transition-transform duration-500 ease-out'
                    }`}
                    style={{ transform: `translateX(-${activeIndex * 100}%)` }}
                  >
                    {items.map((profile) => (
                      <div key={profile.id} className="w-full shrink-0">
                        <div className="relative w-full aspect-[4/3] bg-[#EAECEF]">
                          <SlideImage
                            src={profile.candidateImageUrl}
                            alt={`${profile.candidateName} — ${profile.jobTitle} at ${profile.companyName}`}
                            candidateName={profile.candidateName}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Refined Caption Block (fixed layout to prevent shifts) */}
                {active && (
                  <div className="p-5 sm:p-6">
                    <div className="min-h-[82px] flex flex-col justify-between">
                      <div>
                        <h3 className="text-[17px] sm:text-lg font-bold text-[#071B1C] tracking-tight leading-snug truncate">
                          {active.candidateName}
                        </h3>
                        <p className="text-sm font-semibold text-[#176B68] mt-0.5 truncate">
                          {active.jobTitle}
                        </p>
                      </div>

                      <div className="mt-3 pt-3 border-t border-[#F0F4F3] flex items-center justify-between gap-3">
                        <span className="text-xs text-[#586765] truncate">
                          {active.courseTitle} &middot; Class of {active.placementYear}
                        </span>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <CompanyLogo
                            src={active.companyLogoUrl}
                            companyName={active.companyName}
                          />
                          <span className="text-xs font-semibold text-[#102B46] truncate max-w-[130px]">
                            {active.companyName}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Discreet Progress & Navigation Bar (hidden for single story) */}
                    {hasMultiple && (
                      <div className="mt-4 pt-3.5 border-t border-[#E3ECEA] flex items-center justify-between gap-3">
                        <span className="text-[11px] font-mono font-semibold text-[#586765] tabular-nums">
                          {pad2(activeIndex + 1)} / {pad2(count)}
                        </span>

                        <div
                          className="flex items-center gap-1.5"
                          role="tablist"
                          aria-label="Placement story slides"
                        >
                          {items.map((p, idx) => (
                            <button
                              key={p.id}
                              type="button"
                              role="tab"
                              aria-selected={idx === activeIndex}
                              aria-label={`View placement story ${idx + 1}`}
                              onClick={() => setActiveIndex(idx)}
                              className={`h-1.5 rounded-full transition-all cursor-pointer ${
                                idx === activeIndex
                                  ? 'w-5 bg-[#176B68]'
                                  : 'w-1.5 bg-[#CBD5E1] hover:bg-[#94A3B8]'
                              }`}
                            />
                          ))}
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={goPrev}
                            aria-label="Previous placement story"
                            className="w-8 h-8 rounded-full border border-[#D4E2E0] bg-white flex items-center justify-center text-[#102B46] hover:border-[#176B68] hover:text-[#176B68] transition-colors cursor-pointer"
                          >
                            <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <path d="M15 18l-6-6 6-6" />
                            </svg>
                          </button>
                          <button
                            type="button"
                            onClick={goNext}
                            aria-label="Next placement story"
                            className="w-8 h-8 rounded-full border border-[#D4E2E0] bg-white flex items-center justify-center text-[#102B46] hover:border-[#176B68] hover:text-[#176B68] transition-colors cursor-pointer"
                          >
                            <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <path d="M9 18l6-6-6-6" />
                            </svg>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </Container>
    </section>
  );
}
