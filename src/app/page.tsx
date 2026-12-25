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
import { getPublishedPlacements } from '@/lib/placements/placement-queries';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const { items: placementItems, total: placementTotal } = await getPublishedPlacements(8, 0);

  return (
    <div className="min-h-screen flex flex-col text-[#071B1C] bg-white">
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
