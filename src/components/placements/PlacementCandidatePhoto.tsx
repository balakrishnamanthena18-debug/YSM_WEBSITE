'use client';

import React, { useEffect, useState } from 'react';

interface PlacementCandidatePhotoProps {
  src: string;
  alt: string;
  candidateName: string;
  className?: string;
}

/**
 * Single source of truth for candidate placement photo rendering across:
 * - Admin Edit Profile Live Preview (Slider & Card)
 * - Public Homepage Placement Slider
 * - Public Placement Card View
 *
 * Uses a natural portrait-oriented 4:5 frame with object-contain and zero zoom
 * or artificial scaling so the complete photograph — hair, face, shoulders, and
 * upper body — always remains visible without clipping or distortion.
 */
export function PlacementCandidatePhoto({
  src,
  alt,
  candidateName,
  className = '',
}: PlacementCandidatePhotoProps) {
  const [errored, setErrored] = useState(false);

  useEffect(() => {
    setErrored(false);
  }, [src]);

  const initials = candidateName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  if (errored || !src) {
    return (
      <div
        className={`w-full h-full flex flex-col items-center justify-center bg-[#E6F4F8] text-[#094860] ${className}`}
      >
        <span className="text-3xl font-bold tracking-tight">{initials || 'YSM'}</span>
        <span className="mt-1 text-[11px] font-medium text-[#4C6670]">Verified Graduate</span>
      </div>
    );
  }

  return (
    <div className={`relative w-full h-full overflow-hidden bg-white flex items-center justify-center ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt}
        onError={() => setErrored(true)}
        className="w-full h-full object-contain object-center transition-opacity duration-200"
      />
    </div>
  );
}
