import React from 'react';
import type { Metadata } from 'next';
import { requireAuth } from '@/lib/auth/session';
import { getCertificatesByStudentId } from '@/lib/db';
import { getStudentCourseLifecycles } from '@/lib/learning/course-lifecycle';
import { Container } from '@/components/ui/Container';
import { StudentCertificatesClient } from '@/components/learning/StudentCertificatesClient';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'My Course Certificates | YSM Infotech Learning Portal',
  description: 'View and download your official ISO 9001:2015 course completion certificates.',
};

export default async function CertificatesPage() {
  const user = await requireAuth();
  const [certificates, lifecycles] = await Promise.all([
    getCertificatesByStudentId(user.id),
    getStudentCourseLifecycles(user.id),
  ]);

  return (
    <div className="py-10 sm:py-14 bg-[#F8FAFA] min-h-[85vh] print:min-h-0 print:h-[209mm] print:overflow-hidden print:bg-white print:py-0">
      <Container>
        <div className="max-w-4xl mx-auto mb-10 pb-6 border-b border-[#E3ECEA] text-left print:hidden">
          <span className="font-mono text-xs font-bold text-[#176B68] uppercase tracking-wider block mb-1">
            ACCREDITED CREDENTIALS REGISTRY
          </span>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#111817]">
            Official Course Completion Certificates
          </h1>
          <p className="text-xs sm:text-sm text-[#586765] mt-1">
            Certificates issued by YSM Infotech are ISO 9001:2015 accredited and verifiable via our public verification registry.
          </p>
        </div>

        <StudentCertificatesClient
          certificates={certificates}
          pendingCertificates={lifecycles.pendingCertificates}
        />
      </Container>
    </div>
  );
}
