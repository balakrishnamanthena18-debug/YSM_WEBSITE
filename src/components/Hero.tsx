'use client';

import React from 'react';
import Link from 'next/link';
import { TechMarquee } from './TechMarquee';

export function Hero() {
  return (
    <section
      aria-label="Introduction"
      className="relative w-full bg-white flex flex-col justify-between lg:min-h-[calc(100dvh-76px)] overflow-x-hidden"
    >
      {/* White-to-YSM-Brand-Teal Atmospheric Hero Stage */}
      <div
        className="relative w-full flex-1 flex items-center border-b border-[#E2E8F0] overflow-hidden"
        style={{
          background:
            'radial-gradient(48% 68% at 74% 48%, rgba(255, 255, 255, 0.65) 0%, rgba(22, 140, 131, 0.16) 55%, rgba(255, 255, 255, 0) 100%), linear-gradient(105deg, #FFFFFF 0%, #FFFFFF 36%, #EAF6F5 64%, #C7E8E5 86%, #A3D9D4 100%)',
        }}
      >
        {/* Subtle Right-Side Orbital & Constellation Backdrop */}
        <svg
          className="hidden md:block absolute right-0 top-0 h-full w-[62%] pointer-events-none select-none opacity-75"
          viewBox="0 0 800 540"
          fill="none"
          preserveAspectRatio="xMidYMid slice"
          aria-hidden="true"
        >
          <circle cx="510" cy="270" r="190" stroke="#FFFFFF" strokeOpacity="0.65" strokeWidth="1.2" />
          <circle cx="510" cy="270" r="275" stroke="#FFFFFF" strokeOpacity="0.5" strokeWidth="1" strokeDasharray="4 6" />
          <circle cx="510" cy="270" r="355" stroke="#168C83" strokeOpacity="0.22" strokeWidth="1" />
          <g stroke="#FFFFFF" strokeOpacity="0.55" strokeWidth="0.9">
            <line x1="250" y1="95" x2="380" y2="140" />
            <line x1="380" y1="140" x2="540" y2="75" />
            <line x1="540" y1="75" x2="710" y2="165" />
            <line x1="710" y1="165" x2="755" y2="335" />
            <line x1="755" y1="335" x2="625" y2="455" />
            <line x1="625" y1="455" x2="415" y2="440" />
            <line x1="415" y1="440" x2="265" y2="365" />
          </g>
          <g fill="#FFFFFF" fillOpacity="0.85">
            <circle cx="250" cy="95" r="2.5" />
            <circle cx="380" cy="140" r="3" />
            <circle cx="540" cy="75" r="2.5" />
            <circle cx="710" cy="165" r="3" />
            <circle cx="755" cy="335" r="2.5" />
            <circle cx="625" cy="455" r="3" />
            <circle cx="415" cy="440" r="2.5" />
            <circle cx="265" cy="365" r="2.5" />
          </g>
        </svg>

        <div className="relative z-10 w-full max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-10 py-11 sm:py-14 lg:py-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            {/* LEFT COLUMN: Editorial Headline, Copy, CTAs & Pillar Strip */}
            <div className="lg:col-span-5 flex flex-col items-start text-left">
              <span className="inline-flex items-center gap-2 text-[11px] font-mono font-semibold tracking-[0.06em] uppercase text-[#176B68] bg-white border border-[#E2E8F0] px-3 py-1 rounded-md shadow-2xs mb-5">
                <span className="w-1.5 h-1.5 rounded-full bg-[#168C83] shrink-0" />
                <span>Learn Today. Lead Tomorrow. Build Your Future in Technology.</span>
              </span>

              <h1 className="font-heading font-bold text-[#102B46] text-[30px] sm:text-[36px] lg:text-[40px] leading-[1.1] tracking-[-0.025em] mb-5">
                Transform your future with{' '}
                <span className="text-[#176B68]">
                  Data Analytics, Data Engineer, Data Science, AI &amp; Cloud Computing
                </span>
              </h1>

              <p className="text-[15.5px] sm:text-[16px] leading-[1.68] text-[#475569] max-w-[465px] mb-7">
                Gain industry-ready skills through expert-led live training, hands-on real-world projects, enterprise cloud labs, and personalized 1-on-1 placement guidance.
              </p>

              <div className="flex flex-wrap items-center gap-3 mb-8">
                <Link
                  href="#programs"
                  className="inline-flex items-center justify-center gap-2 h-11 px-6 rounded-lg bg-[#176B68] hover:bg-[#104E4D] text-white text-[14px] font-semibold shadow-2xs transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#176B68]/40"
                >
                  <span>Explore Programs</span>
                  <span aria-hidden="true">&rarr;</span>
                </Link>

                <Link
                  href="/contact"
                  className="inline-flex items-center justify-center h-11 px-5 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] hover:border-[#102B46]/35 text-[#102B46] text-[14px] font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#102B46]/20"
                >
                  Talk to Our Team
                </Link>
              </div>

              {/* Restrained Architectural 3-Pillar Strip */}
              <div className="w-full max-w-[456px] rounded-xl bg-white border border-[#E2E8F0] shadow-[0_4px_18px_-6px_rgba(16,43,70,0.08)] px-4 sm:px-5 py-3.5 grid grid-cols-3 gap-2 sm:gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-8 h-8 rounded-lg bg-[#E6F4F3] text-[#176B68] flex items-center justify-center shrink-0">
                    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <rect x="2" y="3" width="20" height="14" rx="2" />
                      <line x1="8" y1="21" x2="16" y2="21" />
                      <line x1="12" y1="17" x2="12" y2="21" />
                    </svg>
                  </span>
                  <span className="text-[11.5px] sm:text-xs font-bold text-[#102B46] leading-tight">
                    Live Classes
                  </span>
                </div>

                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-8 h-8 rounded-lg bg-[#EFF6FF] text-[#1769AA] flex items-center justify-center shrink-0">
                    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                      <circle cx="9" cy="7" r="4" />
                      <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                    </svg>
                  </span>
                  <span className="text-[11.5px] sm:text-xs font-bold text-[#102B46] leading-tight">
                    Top Mentors
                  </span>
                </div>

                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-8 h-8 rounded-lg bg-[#E6F4F3] text-[#176B68] flex items-center justify-center shrink-0">
                    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <circle cx="12" cy="12" r="10" />
                      <line x1="2" y1="12" x2="22" y2="12" />
                      <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
                    </svg>
                  </span>
                  <span className="text-[11.5px] sm:text-xs font-bold text-[#102B46] leading-tight">
                    Live + LMS
                  </span>
                </div>
              </div>
            </div>

            {/* RIGHT COLUMN: Crisp Enterprise Telemetry Dashboard + Restrained AI Mark */}
            <div className="lg:col-span-7 relative flex items-center justify-center py-2">
              <div className="relative w-full max-w-[680px]">
                {/* Crisp Enterprise Dashboard Frame */}
                <div className="lg:[transform:perspective(1200px)_rotateY(-7deg)_rotateX(2deg)] transition-transform duration-300 rounded-xl bg-white p-4 sm:p-5 border border-[#CBD5E1]/80 shadow-[0_24px_56px_-18px_rgba(16,43,70,0.18),0_2px_8px_rgba(16,43,70,0.04)] tabular-nums">
                  {/* Top Bar */}
                  <div className="flex items-center justify-between mb-3.5 pb-2.5 border-b border-[#F1F5F9] px-0.5">
                    <div className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-[#168C83]" />
                      <span className="text-[12.5px] font-bold text-[#102B46] tracking-tight">
                        Enterprise AI &amp; Data Cloud &mdash; Overview
                      </span>
                    </div>
                    <span className="text-[10.5px] font-mono font-semibold text-[#1769AA] bg-[#EFF6FF] border border-[#1769AA]/15 px-2.5 py-0.5 rounded-md">
                      Live Telemetry
                    </span>
                  </div>

                  {/* 2x2 Data Analytics, Data Engineering, Data Science, AI & Cloud Bento Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                    {/* Top-Left (7 cols): Data Engineering Pipeline Throughput */}
                    <div className="sm:col-span-7 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] p-3.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="text-[11px] font-semibold text-[#64748B] block">
                            Data Pipeline Throughput
                          </span>
                          <div className="flex items-baseline gap-2 mt-0.5">
                            <span className="text-[22px] font-bold text-[#102B46] tracking-tight">
                              2.48 TB
                            </span>
                            <span className="text-[11px] font-bold text-emerald-600">
                              +18.4%
                            </span>
                          </div>
                          <span className="text-[10px] text-[#94A3B8]">daily Lakehouse ETL</span>
                        </div>
                      </div>

                      <svg viewBox="0 0 260 74" className="w-full h-[72px] mt-1 overflow-visible" aria-hidden="true">
                        <defs>
                          <linearGradient id="ysmDataLineFill" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#1769AA" stopOpacity="0.22" />
                            <stop offset="100%" stopColor="#168C83" stopOpacity="0.0" />
                          </linearGradient>
                          <linearGradient id="ysmDataLineStroke" x1="0" y1="0" x2="1" y2="0">
                            <stop offset="0%" stopColor="#1769AA" />
                            <stop offset="100%" stopColor="#16B6B8" />
                          </linearGradient>
                        </defs>
                        <line x1="0" y1="18" x2="260" y2="18" stroke="#E2E8F0" strokeDasharray="3 3" strokeWidth="0.8" />
                        <line x1="0" y1="42" x2="260" y2="42" stroke="#E2E8F0" strokeDasharray="3 3" strokeWidth="0.8" />
                        <path
                          d="M0 58 C22 54, 34 40, 52 46 C70 52, 82 28, 104 34 C126 40, 140 16, 162 24 C184 32, 204 12, 226 16 C240 18, 250 10, 260 6 L260 64 L0 64 Z"
                          fill="url(#ysmDataLineFill)"
                        />
                        <path
                          d="M0 58 C22 54, 34 40, 52 46 C70 52, 82 28, 104 34 C126 40, 140 16, 162 24 C184 32, 204 12, 226 16 C240 18, 250 10, 260 6"
                          fill="none"
                          stroke="url(#ysmDataLineStroke)"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                        />
                        <g fill="#94A3B8" fontSize="8" fontFamily="monospace">
                          <text x="4" y="73">Jan</text>
                          <text x="44" y="73">Feb</text>
                          <text x="84" y="73">Mar</text>
                          <text x="124" y="73">Apr</text>
                          <text x="164" y="73">May</text>
                          <text x="204" y="73">Jun</text>
                          <text x="242" y="73">Jul</text>
                        </g>
                      </svg>
                    </div>

                    {/* Top-Right (5 cols): Cloud Compute Mix */}
                    <div className="sm:col-span-5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] p-3.5 flex flex-col justify-between">
                      <span className="text-[11px] font-bold text-[#102B46] block mb-2">
                        Cloud Compute Mix
                      </span>
                      <div className="flex items-center gap-3">
                        <div className="relative w-16 h-16 shrink-0">
                          <svg viewBox="0 0 36 36" className="w-full h-full -rotate-90" aria-hidden="true">
                            <circle cx="18" cy="18" r="13.5" fill="none" stroke="#E2E8F0" strokeWidth="5" />
                            <circle cx="18" cy="18" r="13.5" fill="none" stroke="#168C83" strokeWidth="5" strokeDasharray="38 100" />
                            <circle cx="18" cy="18" r="13.5" fill="none" stroke="#1769AA" strokeWidth="5" strokeDasharray="27 100" strokeDashoffset="-40" />
                            <circle cx="18" cy="18" r="13.5" fill="none" stroke="#38BDF8" strokeWidth="5" strokeDasharray="21 100" strokeDashoffset="-69" />
                            <circle cx="18" cy="18" r="13.5" fill="none" stroke="#818CF8" strokeWidth="5" strokeDasharray="12 100" strokeDashoffset="-91" />
                          </svg>
                        </div>
                        <div className="space-y-1 text-[10px] flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-1">
                            <span className="flex items-center gap-1.5 text-[#475569] truncate">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#168C83]" />
                              Databricks
                            </span>
                            <span className="font-bold text-[#102B46]">38%</span>
                          </div>
                          <div className="flex items-center justify-between gap-1">
                            <span className="flex items-center gap-1.5 text-[#475569] truncate">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#1769AA]" />
                              MS Fabric
                            </span>
                            <span className="font-bold text-[#102B46]">27%</span>
                          </div>
                          <div className="flex items-center justify-between gap-1">
                            <span className="flex items-center gap-1.5 text-[#475569] truncate">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#38BDF8]" />
                              Azure AKS
                            </span>
                            <span className="font-bold text-[#102B46]">21%</span>
                          </div>
                          <div className="flex items-center justify-between gap-1">
                            <span className="flex items-center gap-1.5 text-[#475569] truncate">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#818CF8]" />
                              Snowflake
                            </span>
                            <span className="font-bold text-[#102B46]">14%</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Bottom-Left (6 cols): AI & Data Science Models */}
                    <div className="sm:col-span-6 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] p-3.5 relative overflow-hidden">
                      <span className="text-[11px] font-bold text-[#102B46] block mb-2.5">
                        AI &amp; Data Science Models
                      </span>
                      <div className="grid grid-cols-12 gap-2 items-center">
                        <div className="col-span-5 flex items-center justify-center opacity-80">
                          <svg viewBox="0 0 110 70" className="w-full h-16" aria-hidden="true">
                            <g fill="#60A5FA">
                              <circle cx="18" cy="22" r="2.2" />
                              <circle cx="28" cy="14" r="2.6" />
                              <circle cx="38" cy="28" r="2.2" />
                              <circle cx="22" cy="42" r="2.2" />
                              <circle cx="56" cy="20" r="2.6" />
                              <circle cx="64" cy="36" r="2.6" />
                              <circle cx="84" cy="22" r="2.6" />
                              <circle cx="92" cy="44" r="2.4" />
                              <circle cx="52" cy="52" r="2.2" />
                            </g>
                            <g stroke="#1769AA" strokeOpacity="0.32" strokeWidth="1">
                              <line x1="18" y1="22" x2="28" y2="14" />
                              <line x1="28" y1="14" x2="56" y2="20" />
                              <line x1="56" y1="20" x2="64" y2="36" />
                              <line x1="64" y1="36" x2="84" y2="22" />
                              <line x1="84" y1="22" x2="92" y2="44" />
                              <line x1="38" y1="28" x2="64" y2="36" />
                              <line x1="22" y1="42" x2="52" y2="52" />
                              <line x1="52" y1="52" x2="64" y2="36" />
                            </g>
                          </svg>
                        </div>
                        <div className="col-span-7 space-y-1.5 text-[10px]">
                          <div className="flex items-center justify-between">
                            <span className="text-[#475569]">LLM Accuracy</span>
                            <span className="font-bold text-[#102B46]">94.2%</span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-[#475569]">Churn Forecast</span>
                            <span className="font-bold text-[#102B46]">91.8%</span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-[#475569]">Anomaly Detect</span>
                            <span className="font-bold text-[#102B46]">97.5%</span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-[#475569]">RAG Latency</span>
                            <span className="font-bold text-[#168C83]">180 ms</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Bottom-Right (6 cols): Predictive Analytics */}
                    <div className="sm:col-span-6 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] p-3.5">
                      <span className="text-[11px] font-bold text-[#102B46] block">
                        Predictive Analytics
                      </span>
                      <div className="flex items-baseline gap-2 mt-0.5 mb-2">
                        <span className="text-[18px] font-bold text-[#102B46]">$ 9.75M</span>
                        <span className="text-[10.5px] font-bold text-emerald-600">+18.3%</span>
                      </div>

                      <div className="flex items-end gap-1.5 h-12 pt-1">
                        {[28, 34, 38, 44, 48, 54, 62, 70, 76, 84, 92, 100].map((h, idx) => (
                          <div
                            key={idx}
                            className="flex-1 rounded-t-sm"
                            style={{
                              height: `${h}%`,
                              background:
                                idx >= 8
                                  ? 'linear-gradient(180deg, #16B6B8 0%, #1769AA 100%)'
                                  : 'linear-gradient(180deg, #38BDF8 0%, #1769AA 100%)',
                              opacity: 0.72 + idx * 0.025,
                            }}
                          />
                        ))}
                      </div>
                      <div className="flex items-center gap-3 mt-2 text-[9.5px] text-[#64748B]">
                        <span className="flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#1769AA]" />
                          Actual
                        </span>
                        <span className="flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#16B6B8]" />
                          AI Forecast
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Restrained Enterprise AI Mark (bottom-left overlap) */}
                <div
                  className="hidden sm:flex flex-col items-center absolute -bottom-4 -left-5 z-20 pointer-events-none select-none"
                  aria-hidden="true"
                >
                  <div className="w-14 h-14 rounded-xl bg-gradient-to-br from-[#102B46] via-[#1769AA] to-[#168C83] border-2 border-white shadow-[0_12px_26px_-6px_rgba(16,43,70,0.35)] flex items-center justify-center">
                    <span className="text-white font-heading font-extrabold text-[20px] tracking-tight">
                      AI
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Scrolling Tech Stack Marquee kept in first viewport */}
      <TechMarquee />
    </section>
  );
}
