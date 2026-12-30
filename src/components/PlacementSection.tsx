'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { Container } from './ui/Container';
import { PlacementCandidatePhoto } from './placements/PlacementCandidatePhoto';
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
  return <PlacementCandidatePhoto src={src} alt={alt} candidateName={candidateName} />;
}

function CompanyLogo({ src, companyName }: { src: string | null; companyName: string }) {
  const [errored, setErrored] = useState(false);
  if (!src || errored) return null;

  return (
    <div className="relative w-5 h-5 shrink-0 rounded bg-white border border-[#D7E7ED] overflow-hidden flex items-center justify-center">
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
      className="relative py-16 sm:py-20 lg:py-24 bg-gradient-to-br from-[#062C3C] via-[#094860] to-[#073649] border-y border-[#0EA5B7]/20 overflow-hidden"
      aria-labelledby="placements-heading"
    >
      {/* Subtle architectural cyan radial highlight */}
      <div
        className="pointer-events-none absolute -top-24 -right-24 w-[480px] h-[480px] rounded-full bg-[#22D3EE]/12 blur-[120px]"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute -bottom-28 left-1/4 w-[420px] h-[420px] rounded-full bg-[#0EA5B7]/12 blur-[110px]"
        aria-hidden="true"
      />

      <Container className="relative z-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          {/* LEFT COLUMN — Editorial Storytelling */}
          <div className="lg:col-span-6 space-y-5">
            <div className="inline-flex items-center gap-3">
              <span className="h-[2px] w-7 rounded-full bg-[#22D3EE]" aria-hidden="true" />
              <span className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#7DD3FC]">
                CAREERS &amp; STUDENT SUCCESS
              </span>
            </div>

            <h2
              id="placements-heading"
              className="text-3xl sm:text-[2.35rem] lg:text-[2.65rem] font-bold tracking-[-0.025em] text-white leading-[1.12] text-balance"
            >
              Where learning becomes{' '}
              <span className="text-[#7DD3FC]">opportunity.</span>
            </h2>

            <p className="text-[15.5px] sm:text-[16px] text-[#D7E7ED] leading-[1.7] max-w-[520px]">
              At YSM Infotech, practical training goes beyond the classroom. We help learners build
              industry-relevant skills, gain confidence and prepare for meaningful career
              opportunities.
            </p>

            <p className="text-xs sm:text-sm font-medium text-[#E6F4F8] border-l-2 border-[#22D3EE] pl-3.5 py-0.5">
              Skills built through practice. Careers shaped through opportunity.
            </p>

            <div className="pt-2 flex flex-wrap items-center gap-3.5">
              <button
                type="button"
                onClick={handleExploreClick}
                className="inline-flex items-center gap-2 h-11 px-6 rounded-lg bg-white hover:bg-[#E6F4F8] text-[#062C3C] text-sm font-bold shadow-sm transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE]"
              >
                <span>Explore placement stories</span>
                <span aria-hidden="true">&rarr;</span>
              </button>

              {hasMoreToLoad && (
                <button
                  type="button"
                  onClick={handleLoadAll}
                  disabled={loadingMore}
                  className="h-11 px-5 rounded-lg border border-white/30 bg-white/10 hover:bg-white/20 text-xs font-semibold text-white backdrop-blur-xs transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {loadingMore ? 'Loading...' : `View All Placements (${total})`}
                </button>
              )}
            </div>

            {error && (
              <p className="text-xs text-rose-200" role="alert">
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
              <div className="max-w-[440px] w-full lg:ml-auto rounded-2xl border border-white/15 bg-white px-7 py-10 sm:px-8 sm:py-11 shadow-[0_24px_60px_-16px_rgba(2,18,26,0.5)] ring-1 ring-white/10 flex flex-col justify-center">
                <div className="w-10 h-10 rounded-xl border border-[#D7E7ED] bg-[#F2F8FA] flex items-center justify-center text-[#094860] mb-4">
                  <svg
                    className="w-4.5 h-4.5"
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
                <p className="text-[15.5px] font-semibold text-[#062C3C] leading-snug">
                  Verified placement stories will appear here as profiles are published.
                </p>
                <p className="mt-2 text-xs sm:text-sm text-[#4C6670] leading-relaxed">
                  Only published graduate placements with documented candidate consent are displayed.
                </p>
              </div>
            ) : (
              <div className="max-w-[368px] sm:max-w-[392px] w-full mx-auto lg:ml-auto lg:mr-0 rounded-[24px] border border-[#E5EAEC] bg-white p-3.5 sm:p-4 shadow-[0_20px_52px_-16px_rgba(6,44,60,0.34),0_2px_10px_rgba(6,44,60,0.06)] overflow-hidden">
                {/* Apple-Inspired Gallery-Matted Portrait Frame (4:5 preserved exactly) */}
                <div className="relative rounded-[14px] border border-[#E5E7EB] bg-white overflow-hidden">
                  <div
                    className={`flex ${
                      prefersReducedMotion ? '' : 'transition-transform duration-500 ease-out'
                    }`}
                    style={{ transform: `translateX(-${activeIndex * 100}%)` }}
                  >
                    {items.map((profile) => (
                      <div key={profile.id} className="w-full shrink-0">
                        <div className="relative w-full aspect-[4/5] bg-white">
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

                {/* Editorial Candidate Profile Block */}
                {active && (
                  <div className="px-2 pt-5 pb-2">
                    <div className="min-h-[86px] flex flex-col justify-between">
                      <div>
                        <span
                          className="block h-[2px] w-7 rounded-full bg-[#0EA5B7] mb-3"
                          aria-hidden="true"
                        />
                        <h3 className="text-[19px] sm:text-[20px] font-bold text-[#123B49] tracking-[-0.02em] leading-[1.2] truncate">
                          {active.candidateName}
                        </h3>
                        <p className="text-[13.5px] font-medium text-[#526A73] mt-1 truncate">
                          {active.jobTitle}
                        </p>
                      </div>

                      <div className="mt-4 pt-3.5 border-t border-[#E5EAEC] flex items-center justify-between gap-3">
                        <span className="text-[12px] text-[#526A73] truncate">
                          {active.courseTitle} &middot; Class of {active.placementYear}
                        </span>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <CompanyLogo
                            src={active.companyLogoUrl}
                            companyName={active.companyName}
                          />
                          <span className="text-[12px] font-bold tracking-[0.02em] text-[#123B49] truncate max-w-[120px]">
                            {active.companyName}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Discreet Progress & Navigation Bar (hidden for single story) */}
                    {hasMultiple && (
                      <div className="mt-4 pt-3.5 border-t border-[#E5EAEC] flex items-center justify-between gap-3">
                        <span className="text-[11px] font-mono font-semibold text-[#4C6670] tabular-nums">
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
                                  ? 'w-5 bg-[#094860]'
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
                            className="w-8 h-8 rounded-full border border-[#D7E7ED] bg-white flex items-center justify-center text-[#082734] hover:border-[#094860] hover:text-[#094860] transition-colors cursor-pointer"
                          >
                            <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <path d="M15 18l-6-6 6-6" />
                            </svg>
                          </button>
                          <button
                            type="button"
                            onClick={goNext}
                            aria-label="Next placement story"
                            className="w-8 h-8 rounded-full border border-[#D7E7ED] bg-white flex items-center justify-center text-[#082734] hover:border-[#094860] hover:text-[#094860] transition-colors cursor-pointer"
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
