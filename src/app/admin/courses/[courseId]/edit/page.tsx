import React from 'react';
import { notFound, redirect } from 'next/navigation';
import { getSession } from '@/lib/auth/session';
import {
  getCourseById,
  getCategories,
  getAllInstructors,
  getSectionsByCourseId,
  getLessonsByCourseId,
} from '@/lib/db';
import { CourseEditorView } from '@/components/admin/CourseEditorView';

interface PageProps {
  params: Promise<{ courseId: string }>;
}

export async function generateMetadata({ params }: PageProps) {
  const { courseId } = await params;
  const course = await getCourseById(courseId);
  return {
    title: course
      ? `Edit ${course.title} | Course Management | YSM Admin`
      : 'Edit Course | YSM Admin',
  };
}

export default async function EditCoursePage({ params }: PageProps) {
  const { courseId } = await params;
  const course = await getCourseById(courseId);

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

  const [categories, instructors, sections, lessons] = await Promise.all([
    getCategories(),
    getAllInstructors(),
    getSectionsByCourseId(course.id),
    getLessonsByCourseId(course.id),
  ]);

  return (
    <CourseEditorView
      initialCourse={course}
      categories={categories}
      instructors={instructors}
      sections={sections}
      lessons={lessons}
    />
  );
}
