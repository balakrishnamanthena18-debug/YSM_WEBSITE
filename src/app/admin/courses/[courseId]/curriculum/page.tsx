import React from 'react';
import { notFound, redirect } from 'next/navigation';
import { getSession } from '@/lib/auth/session';
import { getCourseById, getSectionsByCourseId, getLessonsByCourseId } from '@/lib/db';
import { CurriculumBuilderView } from '@/components/admin/CurriculumBuilderView';

interface CurriculumPageProps {
  params: Promise<{
    courseId: string;
  }>;
}

export const metadata = {
  title: 'Curriculum Builder | YSM Admin LMS',
  description: 'Manage course sections, video lectures, and curriculum hierarchy.',
};

export default async function AdminCurriculumPage({ params }: CurriculumPageProps) {
  const resolvedParams = await params;
  const course = await getCourseById(resolvedParams.courseId);

  if (!course) {
    notFound();
  }

  const session = await getSession();
  if (session?.user.role === 'instructor') {
    const isAssigned =
      course.instructorId === session.user.id ||
      course.instructorIds?.includes(session.user.id);
    if (!isAssigned) {
      redirect('/admin/courses');
    }
  }

  const [sections, lessons] = await Promise.all([
    getSectionsByCourseId(course.id),
    getLessonsByCourseId(course.id),
  ]);

  return (
    <CurriculumBuilderView
      course={course}
      initialSections={sections}
      initialLessons={lessons}
    />
  );
}
