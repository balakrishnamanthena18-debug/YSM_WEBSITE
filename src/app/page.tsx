import { Navbar } from '@/components/Navbar';
import { Hero } from '@/components/Hero';
import { HashRedirectHandler } from '@/components/HashRedirectHandler';
import { ProgramsSection } from '@/components/ProgramsSection';
import { WhatToExpectSection } from '@/components/WhatToExpectSection';
import { AudienceSection } from '@/components/AudienceSection';
import { CareerDestinationsSection } from '@/components/CareerDestinationsSection';
import { PlacementSection } from '@/components/PlacementSection';
import { WhyYSMSection } from '@/components/WhyYSMSection';
import { MotivationSection } from '@/components/MotivationSection';
import { ContactSection } from '@/components/ContactSection';
import { Footer } from '@/components/Footer';
import { JsonLd } from '@/components/seo/JsonLd';
import { siteConfig } from '@/data/site';
import { getPublishedPlacements } from '@/lib/placements/placement-queries';

export const revalidate = 60;

export default async function Home() {
  const { items: placementItems, total: placementTotal } = await getPublishedPlacements(8, 0);

  return (
    <div className="min-h-screen flex flex-col text-[#062C3C] bg-white">
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@graph': [
            {
              '@type': 'Organization',
              '@id': 'https://www.ysminfotech.com/#organization',
              name: siteConfig.name,
              url: 'https://www.ysminfotech.com',
              logo: 'https://www.ysminfotech.com/images/logo/ysm-brand-logo.png',
              email: siteConfig.contact.email,
              telephone: siteConfig.contact.phone,
              sameAs: [
                siteConfig.socialLinks.facebook,
                siteConfig.socialLinks.instagram,
                siteConfig.socialLinks.linkedin,
              ],
            },
            {
              '@type': 'EducationalOrganization',
              '@id': 'https://www.ysminfotech.com/#educational-organization',
              name: siteConfig.name,
              url: 'https://www.ysminfotech.com',
              description: siteConfig.description,
              logo: 'https://www.ysminfotech.com/images/logo/ysm-brand-logo.png',
              parentOrganization: {
                '@id': 'https://www.ysminfotech.com/#organization',
              },
            },
            {
              '@type': 'WebSite',
              '@id': 'https://www.ysminfotech.com/#website',
              url: 'https://www.ysminfotech.com',
              name: 'YSM INFOTECH',
              description: siteConfig.description,
              publisher: {
                '@id': 'https://www.ysminfotech.com/#organization',
              },
            },
          ],
        }}
      />
      <HashRedirectHandler />
      {/* 1. Editorial Hero Stage with Refined Navbar & Asymmetric Hero */}
      <div className="flex flex-col bg-[#FAF8F4]">
        <Navbar />
        <main className="flex-1 flex flex-col">
          <Hero />
        </main>
      </div>

      {/* 2. Programs / Courses Discovery Section */}
      <ProgramsSection />

      {/* 3. Our Approach: What to Expect from us Section */}
      <WhatToExpectSection />

      {/* 4. Audience: Our Courses are Suitable for … Section */}
      <AudienceSection />

      {/* 5. Career Destinations: Where Our Graduates Work */}
      <CareerDestinationsSection />

      {/* 6. Student Placement & Alumni Success */}
      <PlacementSection initialItems={placementItems} initialTotal={placementTotal} />

      {/* 7. About Us & Why Choose Us Section */}
      <WhyYSMSection />

      {/* 7. Academic Motivation Stage: Panoramic Mountain Canvas */}
      <MotivationSection />

      {/* 8. Contact Us Section */}
      <ContactSection />

      {/* 9. Production Footer */}
      <Footer />
    </div>
  );
}
