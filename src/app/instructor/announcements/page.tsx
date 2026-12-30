import React from 'react';
import { requireInstructorOrAdmin } from '@/lib/auth/authorization';
import { getPool } from '@/lib/db/postgres';
import { getInstructorAssignedCourses } from '@/lib/instructor/instructor-queries';
import {
  InstructorAnnouncementsClient,
  type InstructorAnnouncementRow,
} from '@/components/instructor/InstructorAnnouncementsClient';

export const metadata = {
  title: 'Course Announcements | YSM Instructor Portal',
  description: 'Publish and archive course updates strictly for your assigned courses.',
};

export const dynamic = 'force-dynamic';

export default async function InstructorAnnouncementsPage() {
  const user = await requireInstructorOrAdmin();
  const courses = await getInstructorAssignedCourses(user.id, user.role);
  const pool = getPool();

  let announcements: InstructorAnnouncementRow[] = [];
  if (pool) {
    try {
      const res =
        user.role === 'admin'
          ? await pool.query<{
              id: string;
              course_id: string | null;
              course_title: string | null;
              title: string;
              message: string;
              status: string;
              published_at: Date | null;
              created_at: Date;
            }>(`
              SELECT a.id, a.course_id, c.title AS course_title, a.title, a.message, a.status, a.published_at, a.created_at
              FROM public.announcements a
              LEFT JOIN public.courses c ON c.id = a.course_id
              WHERE a.target_audience = 'specific_course'
              ORDER BY a.created_at DESC
              LIMIT 50
            `)
          : await pool.query<{
              id: string;
              course_id: string | null;
              course_title: string | null;
              title: string;
              message: string;
              status: string;
              published_at: Date | null;
              created_at: Date;
            }>(
              `SELECT a.id, a.course_id, c.title AS course_title, a.title, a.message, a.status, a.published_at, a.created_at
               FROM public.announcements a
               LEFT JOIN public.courses c ON c.id = a.course_id
               WHERE a.created_by = $1 AND a.target_audience = 'specific_course'
               ORDER BY a.created_at DESC
               LIMIT 50`,
              [user.id]
            );

      announcements = res.rows.map((r) => ({
        id: r.id,
        courseId: r.course_id,
        courseTitle: r.course_title || 'Course',
        title: r.title,
        message: r.message,
        status: r.status,
        publishedAt: r.published_at ? new Date(r.published_at).toISOString() : null,
        createdAt: new Date(r.created_at).toISOString(),
      }));
    } catch {
      announcements = [];
    }
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6">
      <div className="pb-5 border-b border-[#D7E7ED]">
        <div className="flex items-center gap-2 mb-1">
          <span className="w-2 h-2 rounded-full bg-[#0EA5B7]" />
          <span className="font-mono text-[11px] font-bold text-[#094860] uppercase tracking-wider">
            Learner Updates
          </span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-[#082F3A] tracking-tight">
          Course Announcements
        </h1>
        <p className="text-xs text-[#4C6670] mt-1">
          Post and manage course-scoped announcements strictly for courses assigned to you.
        </p>
      </div>

      <InstructorAnnouncementsClient
        courses={courses.map((c) => ({ id: c.id, title: c.title }))}
        announcements={announcements}
      />
    </div>
  );
}
