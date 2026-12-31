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
      description="View existing quiz and assignment lesson items. Full submission and grading workflows are planned for the next phase."
    >
      <PendingSchemaNotice
        moduleName="Submission & Grading Engine"
        reason="Existing quiz and assignment lessons continue to display in your course curriculum. Advanced student submission uploads, grading rubrics, and persisted quiz attempt tracking are outside the current release scope and are planned for an upcoming development phase."
        requiredTable="Assignment submissions, grading rubrics & quiz attempt tracking"
        notes={`Currently ${assessmentLessons.length} quiz/assignment lesson item(s) exist in your course catalog.`}
      />
    </AdminPageShell>
  );
}
