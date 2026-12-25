'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import type { PublicPlacementProfile } from '@/lib/placements/placement-queries';

export function PlacementCard({ profile }: { profile: PublicPlacementProfile }) {
  const [photoError, setPhotoError] = useState(false);
  const [logoError, setLogoError] = useState(false);

  const initials = profile.candidateName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  return (
    <article className="bg-white border border-[#E3ECEA] rounded-2xl overflow-hidden flex flex-col h-full">
      {/* 1. Candidate photograph at the top */}
      <div className="relative w-full aspect-[4/3] bg-[#F4F7F6] overflow-hidden border-b border-[#E3ECEA]">
        {!photoError && profile.candidateImageUrl ? (
          <Image
            src={profile.candidateImageUrl}
            alt={profile.candidateName}
            fill
            sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
            className="object-cover object-top"
            onError={() => setPhotoError(true)}
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-[#EBF7F5] text-[#176B68] text-2xl font-bold">
            {initials || 'YSM'}
          </div>
        )}
      </div>

      <div className="p-5 flex-1 flex flex-col">
        {/* 2. Candidate full name immediately below the photograph */}
        <h3 className="text-base font-bold text-[#071B1C] leading-snug">
          {profile.candidateName}
        </h3>

        {/* 3. Company logo and company name */}
        <div className="mt-2.5 flex items-center gap-2 min-h-[24px]">
          {profile.companyLogoUrl && !logoError ? (
            <div className="relative w-6 h-6 shrink-0 rounded bg-white border border-[#E3ECEA] overflow-hidden flex items-center justify-center">
              <Image
                src={profile.companyLogoUrl}
                alt={profile.companyName}
                fill
                sizes="24px"
                className="object-contain p-0.5"
                onError={() => setLogoError(true)}
              />
            </div>
          ) : null}
          <span className="text-sm font-semibold text-[#102B46] truncate">
            {profile.companyName}
          </span>
        </div>

        {/* 4. Job designation / role */}
        <p className="mt-1.5 text-sm font-medium text-[#176B68] leading-snug">
          {profile.jobTitle}
        </p>

        {/* 5. Course or training program completed */}
        <p className="mt-3 pt-3 border-t border-[#F0F4F3] text-xs text-[#586765] leading-relaxed">
          <span className="font-semibold text-[#071B1C]">Program:</span> {profile.courseTitle}
        </p>

        {/* 6. Placement year */}
        <p className="mt-1 text-xs text-[#586765]">
          <span className="font-semibold text-[#071B1C]">Placed:</span> {profile.placementYear}
        </p>

        {/* 7. Optional short testimonial */}
        {profile.testimonial ? (
          <blockquote className="mt-3 pt-3 border-t border-[#F0F4F3] text-xs text-[#475569] leading-relaxed italic">
            &ldquo;{profile.testimonial}&rdquo;
          </blockquote>
        ) : null}
      </div>
    </article>
  );
}
