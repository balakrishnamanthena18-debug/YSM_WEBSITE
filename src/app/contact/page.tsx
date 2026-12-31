import React from 'react';
import type { Metadata } from 'next';
import { Navbar } from '@/components/Navbar';
import { ContactView } from '@/components/contact/ContactView';
import { Footer } from '@/components/Footer';

export const metadata: Metadata = {
  title: 'Contact Us',
  description:
    'Contact our support and admissions team for course inquiries, curriculum details, and upcoming training schedules via phone, WhatsApp, or email.',
  alternates: { canonical: '/contact' },
  openGraph: {
    title: 'Contact Us | YSM INFOTECH',
    description:
      'Contact our admissions and technical support team for course inquiries, curriculum syllabi, and upcoming cohort schedules.',
    url: 'https://www.ysminfotech.com/contact',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Contact Us | YSM INFOTECH',
    description:
      'Contact our admissions and technical support team for course inquiries, curriculum syllabi, and upcoming cohort schedules.',
  },
};

export default function ContactPage() {
  return (
    <div className="min-h-screen flex flex-col bg-white text-[#082734] selection:bg-[#0EA5B7]/20 selection:text-[#094860]">
      {/* Universal Navigation Header */}
      <Navbar />

      {/* Main Contact Page View */}
      <main className="flex-1">
        <ContactView />
      </main>

      {/* Universal Footer */}
      <Footer />
    </div>
  );
}

