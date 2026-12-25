import React from 'react';
import { requireAuth } from '@/lib/auth/session';
import { getLearningDashboardData } from '@/lib/learning/dashboard-queries';
import { LearningDashboardView } from '@/components/learning/LearningDashboardView';

export const dynamic = 'force-dynamic';

export default async function LearningDashboardPage() {
  const user = await requireAuth();
  const data = await getLearningDashboardData({
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
  });

  return <LearningDashboardView data={data} />;
}
