import React from 'react';
import type { Metadata } from 'next';
import { Navbar } from '@/components/Navbar';
import { Footer } from '@/components/Footer';
import { CourseMarketplaceView } from '@/components/courses/CourseMarketplaceView';
import { getPublishedCourses, getCategories } from '@/lib/db';

export const metadata: Metadata = {
  title: 'Course Catalogue & Specializations',
  description:
    'Browse and enroll in industry-oriented technology training programs in Artificial Intelligence, Data Analytics, Python, Cloud & DevOps, and Software Architecture.',
  alternates: { canonical: '/courses' },
  openGraph: {
    title: 'Course Catalogue | YSM INFOTECH',
    description:
      'Professional training programs with live interactive labs, 24/7 LMS curriculum access, and ISO 9001:2015 certification.',
    url: 'https://www.ysminfotech.com/courses',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Course Catalogue | YSM INFOTECH',
    description:
      'Professional training programs with live interactive labs, 24/7 LMS curriculum access, and ISO 9001:2015 certification.',
  },
};

export default async function CoursesMarketplacePage() {
  const [courses, categories] = await Promise.all([getPublishedCourses(), getCategories()]);

  return (
    <div className="min-h-screen flex flex-col bg-white text-[#082734] selection:bg-[#0EA5B7]/20 selection:text-[#094860]">
      {/* Universal Fixed Navigation Bar */}
      <Navbar />

      {/* Main Course Marketplace Flow */}
      <main className="flex-1">
        <CourseMarketplaceView
          initialCourses={courses}
          categories={categories}
        />
      </main>

      {/* Universal Footer */}
      <Footer />
    </div>
  );
}
