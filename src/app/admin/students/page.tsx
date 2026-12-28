import React from 'react';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth/session';
import {
  getStudentDirectoryData,
  type StudentSegmentFilter,
  type StudentSortField,
} from '@/lib/admin/student-queries';
import { getGrantEnrollmentCatalogData } from '@/lib/admin/enrollment-catalog';
import { StudentDirectoryClient } from '@/components/admin/StudentDirectoryClient';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Student Management | YSM Admin LMS',
  description: 'Enterprise Student 360 directory, segmentation, bulk actions, and access control.',
};

interface PageProps {
  searchParams: Promise<{
    q?: string;
    status?: string;
    courseId?: string;
    sort?: string;
    page?: string;
  }>;
}

export default async function AdminStudentsPage({ searchParams }: PageProps) {
  const session = await getSession();
  if (!session) redirect('/login');
  if (session.user.role === 'instructor') redirect('/admin/courses');
  if (session.user.role !== 'admin') redirect('/learning');

  const sp = await searchParams;
  const status = (['all', 'active', 'inactive', 'at_risk', 'completed', 'recent'].includes(
    sp.status || ''
  )
    ? sp.status
    : 'all') as StudentSegmentFilter;
  const sort = (['created_at', 'name', 'last_activity', 'progress'].includes(sp.sort || '')
    ? sp.sort
    : 'created_at') as StudentSortField;
  const page = Math.max(1, Number.parseInt(sp.page || '1', 10) || 1);

  const [data, enrollmentCatalog] = await Promise.all([
    getStudentDirectoryData({
      search: sp.q || '',
      status,
      courseId: sp.courseId || '',
      sort,
      page,
      pageSize: 15,
    }),
    getGrantEnrollmentCatalogData(),
  ]);

  return (
    <StudentDirectoryClient
      kpis={data.kpis}
      students={data.students}
      totalFiltered={data.totalFiltered}
      page={data.page}
      totalPages={data.totalPages}
      courses={data.courses}
      enrollmentCourses={enrollmentCatalog.courses}
      enrollmentBatches={enrollmentCatalog.batches}
      initialFilters={{
        search: sp.q || '',
        status,
        courseId: sp.courseId || '',
        sort,
      }}
    />
  );
}
