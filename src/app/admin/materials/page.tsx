import React from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth/session';
import { getAdminMaterialsList } from '@/lib/admin/admin-queries';
import { AdminPageShell } from '@/components/admin/AdminPageShell';

export const dynamic = 'force-dynamic';

export default async function AdminMaterialsPage() {
  const session = await getSession();
  if (!session) redirect('/login');
  if (session.user.role !== 'admin' && session.user.role !== 'instructor') {
    redirect('/learning');
  }

  const instructorFilter =
    session.user.role === 'instructor' ? session.user.id : undefined;
  const materials = await getAdminMaterialsList(instructorFilter);

  return (
    <AdminPageShell
      eyebrow="Academic Management • Curriculum Assets"
      title="Learning Materials"
      description="All lessons, video modules, and curriculum items across your authorized courses."
    >
      <div className="rounded-2xl bg-white border border-[#E3ECEA] shadow-2xs overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[#E3ECEA] bg-[#F8FAFA] text-[11px] font-mono uppercase tracking-wider text-[#586765]">
              <th className="py-3 px-4">Lesson Title</th>
              <th className="py-3 px-4">Course &amp; Module</th>
              <th className="py-3 px-4">Type</th>
              <th className="py-3 px-4">Duration</th>
              <th className="py-3 px-4 text-right">Edit</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E3ECEA] text-sm">
            {materials.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-10 text-center text-sm text-[#586765]">
                  No learning materials found.
                </td>
              </tr>
            ) : (
              materials.map((m) => (
                <tr key={m.id} className="hover:bg-[#F8FAFA]">
                  <td className="py-3 px-4 font-semibold text-[#111817]">
                    {m.title}
                    {m.isPreview && (
                      <span className="ml-2 px-1.5 py-0.5 rounded text-[10px] font-mono bg-[#EBF7F5] text-[#176B68]">
                        Preview
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4">
                    <div className="text-xs font-semibold text-[#111817]">{m.courseTitle}</div>
                    <div className="text-xs text-[#586765]">{m.sectionTitle}</div>
                  </td>
                  <td className="py-3 px-4 font-mono text-xs uppercase text-[#586765]">
                    {m.type}
                  </td>
                  <td className="py-3 px-4 text-xs text-[#586765]">
                    {Math.round(m.durationSeconds / 60)} min
                  </td>
                  <td className="py-3 px-4 text-right">
                    <Link
                      href={`/admin/courses/${m.courseId}/curriculum`}
                      className="text-xs font-bold text-[#176B68] hover:underline"
                    >
                      Open Builder &rarr;
                    </Link>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </AdminPageShell>
  );
}
