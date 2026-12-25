import React from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth/session';
import { getAdminCategoriesSummary } from '@/lib/admin/admin-queries';
import { AdminPageShell } from '@/components/admin/AdminPageShell';

export const dynamic = 'force-dynamic';

export default async function AdminCategoriesPage() {
  const session = await getSession();
  if (!session) redirect('/login');
  if (session.user.role === 'instructor') redirect('/admin/courses');
  if (session.user.role !== 'admin') redirect('/learning');

  const categories = await getAdminCategoriesSummary();

  return (
    <AdminPageShell
      eyebrow="Operations • Taxonomy"
      title="Categories & Programs"
      description="Live course category taxonomy and program distribution from PostgreSQL (course_categories)."
      actions={
        <Link
          href="/admin/courses"
          className="px-4 py-2 rounded-lg bg-[#176B68] hover:bg-[#104E4D] text-white text-xs font-bold transition-colors"
        >
          Manage Courses
        </Link>
      }
    >
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {categories.map((cat) => (
          <div
            key={cat.id}
            className="rounded-2xl bg-white border border-[#E3ECEA] p-5 shadow-2xs flex flex-col justify-between gap-4"
          >
            <div>
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="font-mono text-[11px] font-semibold text-[#176B68]">
                  /{cat.slug}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold ${
                    cat.isActive
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : 'bg-slate-100 text-slate-600 border border-slate-200'
                  }`}
                >
                  {cat.isActive ? 'Active' : 'Inactive'}
                </span>
              </div>
              <h2 className="text-base font-bold text-[#111817]">{cat.name}</h2>
              <p className="text-xs text-[#586765] mt-1 leading-relaxed">
                {cat.description || 'No description configured.'}
              </p>
            </div>
            <div className="pt-3 border-t border-[#E3ECEA] flex items-center justify-between text-xs">
              <span className="text-[#586765]">
                Published: <strong className="text-[#111817]">{cat.publishedCourses}</strong> /{' '}
                {cat.totalCourses}
              </span>
              <span className="font-mono text-[#586765]">Order #{cat.displayOrder}</span>
            </div>
          </div>
        ))}
      </div>
    </AdminPageShell>
  );
}
