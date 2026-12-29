'use client';

import React from 'react';
import Link from 'next/link';
import { TechMarquee } from './TechMarquee';

export function Hero() {
  return (
    <section
      aria-label="Introduction"
      className="relative w-full min-h-[calc(100svh-68px)] sm:min-h-[calc(100svh-73px)] lg:h-[calc(100svh-73px)] lg:min-h-[580px] bg-[#094860] flex flex-col justify-between overflow-x-hidden"
    >
      {/* Full-Bleed Photographic Hero Stage sized so Navbar + Hero + TechMarquee fit in 100vh */}
      <div className="relative w-full flex-1 min-h-[480px] lg:min-h-0 flex items-stretch overflow-hidden bg-[#094860]">
        {/* Centered Full-Height Photographic Stage */}
        <div className="ysm-hero-stage relative flex-1 w-full mx-auto flex items-center">
          {/* Mobile / Tablet Background Image (< 1024px) */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/images/hero/Data Engineering Online Learning Setup.png"
            alt="YSM Infotech student attending a live Data Engineer online training session"
            className="lg:hidden absolute inset-0 w-full h-full object-cover object-center select-none pointer-events-none"
          />
          {/* Desktop Background Image (>= 1024px) */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/images/hero/Data Engineering Online Learning Desk (1).png"
            alt="YSM Infotech student attending a live Data Engineer online training session"
            className="hidden lg:block absolute inset-0 w-full h-full object-cover object-right select-none pointer-events-none"
          />

          {/* Subtle right-edge fade when stage is narrower than ultrawide/4K viewport */}
          <div
            className="hidden min-[1921px]:block absolute inset-y-0 right-0 w-36 pointer-events-none"
            aria-hidden="true"
            style={{
              background: 'linear-gradient(270deg, #094860 0%, rgba(9, 72, 96, 0) 100%)',
            }}
          />

          {/* Deep Ocean Teal-Blue Left Gradient Scrim for Seamless Blend & Readability */}
          <div
            className="absolute inset-0 pointer-events-none"
            aria-hidden="true"
            style={{
              background:
                'linear-gradient(90deg, rgba(8, 70, 95, 1) 0%, rgba(10, 86, 114, 1) 28%, rgba(13, 102, 134, 0.86) 44%, rgba(17, 118, 150, 0.28) 62%, rgba(17, 118, 150, 0) 78%)',
            }}
          />
          {/* Extra mobile readability overlay */}
          <div
            className="absolute inset-0 bg-[#08465F]/65 lg:hidden pointer-events-none"
            aria-hidden="true"
          />

          <div className="ysm-container relative z-10 w-full mx-auto px-5 sm:px-8 md:px-12 lg:px-16 pt-8 pb-16 sm:pt-10 sm:pb-20 lg:pt-10 lg:pb-20">
            <div className="max-w-[540px] 2xl:max-w-[600px] min-[2400px]:max-w-[660px] flex flex-col items-start text-left">
            {/* ISO Pill Badge */}
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#0C5E7B]/65 border border-[#22D3EE]/35 backdrop-blur-xs mb-5">
              <svg
                className="w-4 h-4 text-[#22D3EE] shrink-0"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                <path d="m9 12 2 2 4-4" />
              </svg>
              <span className="text-[11.5px] sm:text-xs font-medium tracking-wide text-white/95">
                ISO 9001:2015 Certified &bull; 1,000+ Alumni
              </span>
            </div>

            {/* Main Headline */}
            <h1 className="ysm-hero-title font-heading font-bold text-white text-[30px] sm:text-[38px] lg:text-[44px] 2xl:text-[50px] leading-[1.12] tracking-[-0.02em] mb-4">
              Become an <span className="text-[#22D3EE]">expert</span> in
              <br />
              Data Science &amp; Cloud Computing
            </h1>

            {/* Supporting Copy */}
            <p className="font-sans text-[14.5px] sm:text-[15.5px] leading-[1.65] text-white/90 font-normal max-w-[480px] mb-6">
              Interactive live training, real-time enterprise cloud labs &amp; 1-on-1 placement guidance taught by senior industry practitioners.
            </p>

            {/* 4-Column Feature Row with Subtle Vertical Dividers */}
            <div className="w-full max-w-[500px] grid grid-cols-2 sm:grid-cols-4 gap-y-4 sm:gap-y-0 py-2 mb-6">
              <div className="flex flex-col items-center text-center px-2 sm:border-r sm:border-white/25">
                <svg
                  className="w-5 h-5 text-white mb-1.5"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="2" />
                  <path d="M16.24 7.76a6 6 0 0 1 0 8.49m-8.48-.01a6 6 0 0 1 0-8.49m11.31-2.82a10 10 0 0 1 0 14.14m-14.14 0a10 10 0 0 1 0-14.14" />
                </svg>
                <span className="text-[11.5px] font-medium text-white leading-tight">
                  Live
                  <br />
                  Online Classes
                </span>
              </div>

              <div className="flex flex-col items-center text-center px-2 sm:border-r sm:border-white/25">
                <svg
                  className="w-5 h-5 text-white mb-1.5"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect x="3" y="4" width="18" height="12" rx="2" />
                  <path d="M2 20h20" />
                  <polygon points="10 8 15 10.5 10 13 10 8" fill="currentColor" stroke="none" />
                </svg>
                <span className="text-[11.5px] font-medium text-white leading-tight">
                  Hands-on
                  <br />
                  Projects
                </span>
              </div>

              <div className="flex flex-col items-center text-center px-2 sm:border-r sm:border-white/25">
                <svg
                  className="w-5 h-5 text-white mb-1.5"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="8" r="6" />
                  <path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11" />
                </svg>
                <span className="text-[11.5px] font-medium text-white leading-tight">
                  Industry
                  <br />
                  Certification
                </span>
              </div>

              <div className="flex flex-col items-center text-center px-2">
                <svg
                  className="w-5 h-5 text-white mb-1.5"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                  <circle cx="9" cy="7" r="4" />
                  <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                  <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                </svg>
                <span className="text-[11.5px] font-medium text-white leading-tight">
                  Placement
                  <br />
                  Support
                </span>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center gap-3.5">
              <Link
                href="#programs"
                className="inline-flex items-center justify-center h-11 px-7 rounded-lg bg-white hover:bg-[#F0F9FF] text-[#0A4A63] text-[14px] font-bold shadow-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE]"
              >
                Start Learning
              </Link>

              <Link
                href="/courses"
                className="inline-flex items-center justify-center h-11 px-7 rounded-lg border border-white/65 bg-white/5 hover:bg-white/15 text-white text-[14px] font-semibold backdrop-blur-xs transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
              >
                Full Catalog
              </Link>
            </div>
          </div>
          </div>
        </div>

        {/* Layered Bottom S-Curve Wave Transition into TechMarquee */}
        <div
          className="absolute bottom-0 left-0 right-0 w-full overflow-hidden leading-none pointer-events-none select-none z-20"
          aria-hidden="true"
        >
          <svg
            viewBox="0 0 1440 130"
            preserveAspectRatio="none"
            className="block w-full h-[60px] sm:h-[80px] lg:h-[96px]"
          >
            {/* Bright Cyan Accent Ribbon */}
            <path
              d="M0,58 C240,6 460,96 760,72 C1060,48 1260,94 1440,26 L1440,130 L0,130 Z"
              fill="#22D3EE"
              fillOpacity="0.95"
            />
            {/* Secondary Aqua Highlight */}
            <path
              d="M0,74 C250,24 470,108 770,84 C1070,60 1270,106 1440,42 L1440,130 L0,130 Z"
              fill="#38BDF8"
              fillOpacity="0.48"
            />
            {/* Foreground Deep Ocean-Teal Wave Flowing Seamlessly into TechMarquee (#08465F) */}
            <path
              d="M0,90 C260,46 480,118 780,96 C1080,74 1280,116 1440,60 L1440,130 L0,130 Z"
              fill="#08465F"
            />
          </svg>
        </div>
      </div>

      {/* Scrolling Tech Stack Marquee kept in first viewport */}
      <TechMarquee />
    </section>
  );
}
