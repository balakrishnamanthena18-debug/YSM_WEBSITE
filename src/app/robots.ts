import type { MetadataRoute } from 'next';
import { getAppBaseUrl } from '@/lib/email/mailer';

export default function robots(): MetadataRoute.Robots {
  const baseUrl = getAppBaseUrl() || 'https://ysminfotech.com';

  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/courses', '/courses/', '/about', '/contact', '/e-learning'],
        disallow: [
          '/admin',
          '/admin/',
          '/learning',
          '/learning/',
          '/api/',
          '/checkout',
          '/checkout/',
          '/login',
          '/register',
          '/forgot-password',
          '/reset-password',
        ],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
