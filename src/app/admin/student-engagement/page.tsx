import React from 'react';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth/session';
import {
  EngagementQueryParams,
  FollowUpStatus,
  getEngagementDashboardData,
} from '@/lib/admin/engagement-queries';
import { EngagementSegment } from '@/lib/admin/engagement-engine';
import { StudentEngagementClient } from '@/components/admin/StudentEngagementClient';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Student Engagement & Retention | YSM Admin LMS',
};

export default async function AdminStudentEngagementPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await getSession();
  if (!session) redirect('/login');
  if (session.user.role === 'instructor') redirect('/admin/courses');
  if (session.user.role !== 'admin') redirect('/learning');

  const sp = await searchParams;
  const pick = (k: string) => {
    const v = sp[k];
    return typeof v === 'string' ? v : undefined;
  };

  const data = await getEngagementDashboardData({
    search: pick('search'),
    activityPeriod: pick('activityPeriod') as EngagementQueryParams['activityPeriod'],
    courseId: pick('courseId'),
    segment: pick('segment') as 'all' | EngagementSegment | undefined,
    completionStatus: pick('completionStatus') as EngagementQueryParams['completionStatus'],
    expiryFilter: pick('expiryFilter') as EngagementQueryParams['expiryFilter'],
    followUpStatus: pick('followUpStatus') as 'all' | FollowUpStatus | undefined,
    progressRange: pick('progressRange') as EngagementQueryParams['progressRange'],
    sort: pick('sort') as EngagementQueryParams['sort'],
    page: Number(pick('page') || '1'),
    thresholds: {
      activeDays: pick('activeDays') ? Number(pick('activeDays')) : undefined,
      atRiskDays: pick('atRiskDays') ? Number(pick('atRiskDays')) : undefined,
      inactiveDays: pick('inactiveDays') ? Number(pick('inactiveDays')) : undefined,
    },
  });

  return (
    <StudentEngagementClient
      data={data}
      initialFilters={{
        search: pick('search') || '',
        activityPeriod: pick('activityPeriod') || 'all',
        courseId: pick('courseId') || 'all',
        segment: pick('segment') || 'all',
        completionStatus: pick('completionStatus') || 'all',
        expiryFilter: pick('expiryFilter') || 'all',
        followUpStatus: pick('followUpStatus') || 'all',
        progressRange: pick('progressRange') || 'all',
        sort: pick('sort') || 'risk_desc',
      }}
    />
  );
}
