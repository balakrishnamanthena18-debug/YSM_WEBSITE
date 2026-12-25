import React from 'react';
import { notFound, redirect } from 'next/navigation';
import { getSession } from '@/lib/auth/session';
import { getCourseById, getLiveBatches, getAllInstructors, getBatchEnrollments } from '@/lib/db';
import { LiveBatchesView } from '@/components/admin/LiveBatchesView';

interface BatchesPageProps {
  params: Promise<{
    courseId: string;
  }>;
}

export const metadata = {
  title: 'Live Batches & Schedules | YSM Admin LMS',
  description: 'Manage cohort batches, class schedules, meeting links, and attendance.',
};

export default async function AdminLiveBatchesPage({ params }: BatchesPageProps) {
  const resolvedParams = await params;
  const course = await getCourseById(resolvedParams.courseId);

  if (!course) {
    notFound();
  }

  const session = await getSession();
  const isInstructor = session?.user.role === 'instructor';
  if (isInstructor) {
    const isAssigned =
      course.instructorId === session?.user.id ||
      course.instructorIds?.includes(session?.user.id);
    if (!isAssigned) {
      redirect('/admin/courses');
    }
  }

  const [allBatches, instructors, allBatchEnrollments] = await Promise.all([
    getLiveBatches(course.id),
    getAllInstructors(),
    getBatchEnrollments(),
  ]);

  // Instructors only see their own assigned live batches:
  const batches = isInstructor
    ? allBatches.filter((b) => b.instructorId === session?.user.id)
    : allBatches;

  // Instructors only see student enrollments in batches they teach:
  const assignedBatchIds = new Set(batches.map((b) => b.id));
  const batchEnrollments = isInstructor
    ? allBatchEnrollments.filter((be) => assignedBatchIds.has(be.batchId))
    : allBatchEnrollments;

  return (
    <LiveBatchesView
      course={course}
      initialBatches={batches}
      instructors={instructors}
      batchEnrollments={batchEnrollments}
    />
  );
}
