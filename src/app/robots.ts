import type { MetadataRoute } from 'next';
import { getAppBaseUrl } from '@/lib/email/mailer';

export default function robots(): MetadataRoute.Robots {
  const baseUrl = getAppBaseUrl() || 'https://www.ysminfotech.com';

  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/courses', '/courses/', '/about', '/contact', '/e-learning'],
        disallow: [
          '/admin',
          '/admin/',
          '/instructor',
          '/instructor/',
          '/learning',
          '/learning/',
          '/api/',
          '/checkout',
          '/checkout/',
          '/login',
          '/register',
          '/forgot-password',
          '/reset-password',
          '/activate-account',
          '/elearning',
          '/verify',
        ],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
    host: baseUrl,
  };
}
