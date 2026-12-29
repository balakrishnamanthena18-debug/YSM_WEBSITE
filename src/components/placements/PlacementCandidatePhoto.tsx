'use client';

import React, { useEffect, useRef, useState } from 'react';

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
 * Uses a consistent 4:3 edge-to-edge frame with intelligent vertical focal positioning:
 * - Portrait photos (ratio < 1.15): object-cover anchored slightly above center (50% 14%)
 *   so the candidate fills the viewport width naturally with head, face, tie/collar, and
 *   shoulders clearly framed and zero ID-card side margins or blurred backgrounds.
 * - Square / 4:3 / landscape photos (ratio >= 1.15): object-cover object-center (50% 50%).
 */
export function PlacementCandidatePhoto({
  src,
  alt,
  candidateName,
  className = '',
}: PlacementCandidatePhotoProps) {
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [errored, setErrored] = useState(false);
  // Default to portrait focal framing until natural ratio is evaluated (prevents flash on SSR/cache)
  const [isPortrait, setIsPortrait] = useState(true);

  const evaluateRatio = (img: HTMLImageElement | null) => {
    if (!img || img.naturalWidth <= 0 || img.naturalHeight <= 0) return;
    const ratio = img.naturalWidth / img.naturalHeight;
    setIsPortrait(ratio < 1.15);
  };

  useEffect(() => {
    setErrored(false);
    if (imgRef.current?.complete) {
      evaluateRatio(imgRef.current);
    }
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
    <div className={`relative w-full h-full overflow-hidden bg-white ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={imgRef}
        src={src}
        alt={alt}
        onLoad={(e) => evaluateRatio(e.currentTarget)}
        onError={() => setErrored(true)}
        style={{
          objectPosition: isPortrait ? '50% 14%' : '50% 50%',
        }}
        className="w-full h-full object-cover transition-opacity duration-200"
      />
    </div>
  );
}
