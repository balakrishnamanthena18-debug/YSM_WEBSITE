import React from 'react';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth/session';
import { getAdminMaterialsList } from '@/lib/admin/admin-queries';
import { AdminPageShell, PendingSchemaNotice } from '@/components/admin/AdminPageShell';

export const dynamic = 'force-dynamic';

export default async function AdminAssessmentsPage() {
  const session = await getSession();
  if (!session) redirect('/login');
  if (session.user.role !== 'admin' && session.user.role !== 'instructor') {
    redirect('/learning');
  }

  const instructorFilter =
    session.user.role === 'instructor' ? session.user.id : undefined;
  const allLessons = await getAdminMaterialsList(instructorFilter);
  const assessmentLessons = allLessons.filter(
    (l) => l.type === 'quiz' || l.type === 'assignment'
  );

  return (
    <AdminPageShell
      eyebrow="Academic Management • Evaluations"
      title="Assignments & Assessments"
      description="Track quiz/assignment lessons and review database schema readiness for submission grading."
    >
      <PendingSchemaNotice
        moduleName="Submission & Grading Engine"
        reason="The current PostgreSQL schema stores lesson items with type 'quiz' or 'assignment', but does not yet include dedicated tables for student assignment submissions, rubrics, or persisted quiz attempts."
        requiredTable="assignments, assignment_submissions, quizzes, quiz_attempts"
        notes={`Currently ${assessmentLessons.length} quiz/assignment lesson item(s) exist in public.lessons.`}
      />
    </AdminPageShell>
  );
}
