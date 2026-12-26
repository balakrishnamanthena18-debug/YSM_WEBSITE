import type { MetadataRoute } from 'next';
import { getAllCourseSlugs } from '@/data/courses';
import { getAppBaseUrl } from '@/lib/email/mailer';

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = getAppBaseUrl() || 'https://ysminfotech.com';
  const lastModified = new Date('2026-12-25T00:00:00.000Z');

  const staticRoutes: MetadataRoute.Sitemap = [
    { url: `${baseUrl}/`, lastModified, changeFrequency: 'weekly', priority: 1.0 },
    { url: `${baseUrl}/courses`, lastModified, changeFrequency: 'weekly', priority: 0.9 },
    { url: `${baseUrl}/e-learning`, lastModified, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${baseUrl}/about`, lastModified, changeFrequency: 'monthly', priority: 0.7 },
    { url: `${baseUrl}/contact`, lastModified, changeFrequency: 'monthly', priority: 0.7 },
  ];

  const courseRoutes: MetadataRoute.Sitemap = getAllCourseSlugs().map((slug) => ({
    url: `${baseUrl}/courses/${slug}`,
    lastModified,
    changeFrequency: 'weekly',
    priority: 0.8,
  }));

  return [...staticRoutes, ...courseRoutes];
}
