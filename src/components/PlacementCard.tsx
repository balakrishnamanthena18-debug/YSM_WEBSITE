'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import { PlacementCandidatePhoto } from './placements/PlacementCandidatePhoto';
import type { PublicPlacementProfile } from '@/lib/placements/placement-queries';

export function PlacementCard({ profile }: { profile: PublicPlacementProfile }) {
  const [logoError, setLogoError] = useState(false);

  return (
    <article className="bg-white border border-[#E5EAEC] rounded-[24px] p-3.5 sm:p-4 shadow-[0_12px_32px_-14px_rgba(6,44,60,0.14),0_2px_6px_rgba(6,44,60,0.04)] overflow-hidden flex flex-col h-full">
      {/* 1. Edge-to-Edge Portrait Frame (4:5 preserved exactly) */}
      <div className="relative w-full aspect-[4/5] rounded-[14px] border border-[#E5E7EB] bg-white overflow-hidden">
        <PlacementCandidatePhoto
          src={profile.candidateImageUrl}
          alt={profile.candidateName}
          candidateName={profile.candidateName}
        />
      </div>

      <div className="px-2 pt-5 pb-2 flex-1 flex flex-col">
        {/* 2. Subtle teal editorial accent + candidate name & designation */}
        <span
          className="block h-[2px] w-7 rounded-full bg-[#0EA5B7] mb-3"
          aria-hidden="true"
        />
        <h3 className="text-[19px] font-bold text-[#123B49] tracking-[-0.02em] leading-[1.2]">
          {profile.candidateName}
        </h3>
        <p className="mt-1 text-[13.5px] font-medium text-[#526A73] leading-snug">
          {profile.jobTitle}
        </p>

        {/* 3. Subtle 1px divider + Program left / Company right footer */}
        <div className="mt-4 pt-3.5 border-t border-[#E5EAEC] flex items-center justify-between gap-3">
          <span className="text-[12px] text-[#526A73] truncate">
            {profile.courseTitle} &middot; Class of {profile.placementYear}
          </span>

          <div className="flex items-center gap-1.5 shrink-0">
            {profile.companyLogoUrl && !logoError ? (
              <div className="relative w-5 h-5 shrink-0 rounded bg-white border border-[#E5EAEC] overflow-hidden flex items-center justify-center">
                <Image
                  src={profile.companyLogoUrl}
                  alt={profile.companyName}
                  fill
                  sizes="20px"
                  className="object-contain p-0.5"
                  onError={() => setLogoError(true)}
                />
              </div>
            ) : null}
            <span className="text-[12px] font-bold tracking-[0.02em] text-[#123B49] truncate max-w-[120px]">
              {profile.companyName}
            </span>
          </div>
        </div>

        {/* 4. Optional short testimonial */}
        {profile.testimonial ? (
          <blockquote className="mt-3.5 pt-3.5 border-t border-[#E5EAEC] text-[12px] text-[#526A73] leading-relaxed italic">
            &ldquo;{profile.testimonial}&rdquo;
          </blockquote>
        ) : null}
      </div>
    </article>
  );
}
