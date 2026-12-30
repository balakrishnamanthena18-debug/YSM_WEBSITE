'use client';

import { useEffect } from 'react';

/**
 * Client-side redirect for legacy `#about` hash links without using
 * inline `dangerouslySetInnerHTML` scripts.
 */
export function LegacyHashRedirect() {
  useEffect(() => {
    const redirectIfLegacyAbout = () => {
      if (window.location.hash === '#about') {
        window.location.replace('/about');
      }
    };

    redirectIfLegacyAbout();
    window.addEventListener('hashchange', redirectIfLegacyAbout);
    return () => window.removeEventListener('hashchange', redirectIfLegacyAbout);
  }, []);

  return null;
}
