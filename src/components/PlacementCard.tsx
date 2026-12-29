'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import { PlacementCandidatePhoto } from './placements/PlacementCandidatePhoto';
import type { PublicPlacementProfile } from '@/lib/placements/placement-queries';

export function PlacementCard({ profile }: { profile: PublicPlacementProfile }) {
  const [logoError, setLogoError] = useState(false);

  return (
    <article className="bg-white border border-[#D7E7ED] rounded-2xl overflow-hidden flex flex-col h-full">
      {/* 1. Candidate photograph at the top (unified framing contract) */}
      <div className="relative w-full aspect-[4/3] bg-[#EBF6F9] overflow-hidden border-b border-[#D7E7ED]">
        <PlacementCandidatePhoto
          src={profile.candidateImageUrl}
          alt={profile.candidateName}
          candidateName={profile.candidateName}
        />
      </div>

      <div className="p-5 flex-1 flex flex-col">
        {/* 2. Candidate full name immediately below the photograph */}
        <h3 className="text-base font-bold text-[#062C3C] leading-snug">
          {profile.candidateName}
        </h3>

        {/* 3. Company logo and company name */}
        <div className="mt-2.5 flex items-center gap-2 min-h-[24px]">
          {profile.companyLogoUrl && !logoError ? (
            <div className="relative w-6 h-6 shrink-0 rounded bg-white border border-[#D7E7ED] overflow-hidden flex items-center justify-center">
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
          <span className="text-sm font-semibold text-[#082734] truncate">
            {profile.companyName}
          </span>
        </div>

        {/* 4. Job designation / role */}
        <p className="mt-1.5 text-sm font-medium text-[#094860] leading-snug">
          {profile.jobTitle}
        </p>

        {/* 5. Course or training program completed */}
        <p className="mt-3 pt-3 border-t border-[#F2F8FA] text-xs text-[#4C6670] leading-relaxed">
          <span className="font-semibold text-[#062C3C]">Program:</span> {profile.courseTitle}
        </p>

        {/* 6. Placement year */}
        <p className="mt-1 text-xs text-[#4C6670]">
          <span className="font-semibold text-[#062C3C]">Placed:</span> {profile.placementYear}
        </p>

        {/* 7. Optional short testimonial */}
        {profile.testimonial ? (
          <blockquote className="mt-3 pt-3 border-t border-[#F2F8FA] text-xs text-[#475569] leading-relaxed italic">
            &ldquo;{profile.testimonial}&rdquo;
          </blockquote>
        ) : null}
      </div>
    </article>
  );
}
