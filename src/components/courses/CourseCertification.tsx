'use client';

import React from 'react';
import { DetailedCourse } from '@/data/courses/types';
import { Container } from '@/components/ui/Container';
import { YsmBrandedCertificate } from '@/components/certificates/YsmBrandedCertificate';

interface CourseCertificationProps {
  course: DetailedCourse;
}

export function CourseCertification({ course }: CourseCertificationProps) {
  return (
    <section className="py-14 sm:py-20 bg-[#F2F8FA] border-b border-[#D7E7ED]">
      <Container>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          {/* Left Column: Authentic Certification Details */}
          <div className="lg:col-span-5 space-y-6">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-md text-xs font-semibold bg-white text-[#094860] border border-[#D7E7ED]">
              <span>CERTIFICATION</span>
              <span>&bull;</span>
              <span>ISO 9001:2015</span>
            </div>

            <h2 className="text-2xl sm:text-3xl md:text-4xl font-bold tracking-tight text-[#082734] leading-tight">
              Course Completion Certificate
            </h2>

            <div className="space-y-3">
              <p className="text-sm font-semibold text-[#094860] uppercase tracking-wider font-mono">
                Students will receive:
              </p>
              <div className="inline-flex items-center gap-3 px-4 py-3 rounded-lg bg-white border border-[#D7E7ED] text-base font-bold text-[#082734]">
                <span className="w-2 h-2 rounded-full bg-[#0EA5B7]" />
                <span>Course Completion Certificate</span>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-[#D7E7ED] p-5 sm:p-6">
              <div className="text-xs font-mono font-bold uppercase tracking-wider text-[#094860] mb-1">
                ISO 9001:2015 Certified
              </div>
              <p className="text-sm text-[#4C6670] leading-relaxed">
                As an ISO-certified organization, we are committed to delivering high-quality, hands-on training with real time projects . Join us and take the next step in your tech career!
              </p>
            </div>
          </div>

          {/* Right Column: Official Institutional Certificate Preview */}
          <div className="lg:col-span-7">
            <div className="rounded-xl border border-[#D7E7ED] bg-white p-2.5 sm:p-4 shadow-sm">
              <YsmBrandedCertificate
                studentName="Student Name"
                courseTitle={course.title}
                certificateNumber="SAMPLE-PREVIEW"
                verificationCode="YSM-VERIFY"
                issuedAt="Upon Course Completion"
                accreditationBadge="ISO 9001:2015 Certified"
                isPreviewDraft
              />
              <p className="mt-2.5 text-center text-[11px] font-mono text-[#526A73]">
                Sample layout preview &bull; Issued credentials include your unique Certificate ID &amp; verification QR code.
              </p>
            </div>
          </div>
        </div>
      </Container>
    </section>
  );
}
