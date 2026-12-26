import React from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth/session';
import { getUserRoleCounts, getUsersPage } from '@/lib/db';
import { AdminPageShell } from '@/components/admin/AdminPageShell';

export const dynamic = 'force-dynamic';

export default async function AdminRolesPage({
  searchParams,
}: {
  searchParams?: Promise<{ page?: string }>;
}) {
  const session = await getSession();
  if (!session) redirect('/login');
  if (session.user.role === 'instructor') redirect('/admin/courses');
  if (session.user.role !== 'admin') redirect('/learning');

  const resolvedParams = searchParams ? await searchParams : {};
  const requestedPage = Math.max(1, Number.parseInt(resolvedParams.page || '1', 10) || 1);

  const [counts, usersPage] = await Promise.all([
    getUserRoleCounts(),
    getUsersPage({ page: requestedPage, pageSize: 25 }),
  ]);
  const users = usersPage.items;

  return (
    <AdminPageShell
      eyebrow="Reports & Configuration • RBAC"
      title="Faculty & Roles"
      description="Live user role distribution and server-enforced RBAC policy matrix from PostgreSQL (users)."
    >
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-2xl bg-white border border-[#E3ECEA] p-5 shadow-2xs">
          <div className="text-[11px] font-mono uppercase text-[#586765]">Admins</div>
          <div className="text-2xl font-bold text-[#111817] mt-1">{counts.admin}</div>
        </div>
        <div className="rounded-2xl bg-white border border-[#E3ECEA] p-5 shadow-2xs">
          <div className="text-[11px] font-mono uppercase text-[#586765]">Instructors</div>
          <div className="text-2xl font-bold text-[#176B68] mt-1">{counts.instructor}</div>
        </div>
        <div className="rounded-2xl bg-white border border-[#E3ECEA] p-5 shadow-2xs">
          <div className="text-[11px] font-mono uppercase text-[#586765]">Students</div>
          <div className="text-2xl font-bold text-[#111817] mt-1">{counts.student}</div>
        </div>
      </div>

      <div className="rounded-2xl bg-white border border-[#E3ECEA] shadow-2xs overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[#E3ECEA] bg-[#F8FAFA] text-[11px] font-mono uppercase tracking-wider text-[#586765]">
              <th className="py-3 px-4">Name</th>
              <th className="py-3 px-4">Email</th>
              <th className="py-3 px-4">Role</th>
              <th className="py-3 px-4">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E3ECEA] text-sm">
            {users.map((u) => (
              <tr key={u.id} className="hover:bg-[#F8FAFA]">
                <td className="py-3 px-4 font-semibold text-[#111817]">{u.name}</td>
                <td className="py-3 px-4 text-xs text-[#586765]">{u.email}</td>
                <td className="py-3 px-4 font-mono text-xs font-bold uppercase text-[#176B68]">
                  {u.role}
                </td>
                <td className="py-3 px-4">
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    {u.isActive ? 'Active' : 'Inactive'}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#586765]">
        <div className="font-mono">
          Showing {users.length} of {usersPage.total} users • Page {usersPage.page} of {usersPage.totalPages}
        </div>
        {usersPage.totalPages > 1 && (
          <div className="flex items-center gap-2">
            {usersPage.page > 1 ? (
              <Link
                href={`/admin/roles?page=${usersPage.page - 1}`}
                className="px-3 py-1.5 rounded-lg border border-[#E3ECEA] bg-white hover:bg-[#F8FAFA] font-semibold text-[#111817]"
              >
                &larr; Previous
              </Link>
            ) : (
              <span className="px-3 py-1.5 rounded-lg border border-[#E3ECEA] bg-[#F8FAFA] text-[#9AA8A6]">
                &larr; Previous
              </span>
            )}
            {usersPage.page < usersPage.totalPages ? (
              <Link
                href={`/admin/roles?page=${usersPage.page + 1}`}
                className="px-3 py-1.5 rounded-lg border border-[#E3ECEA] bg-white hover:bg-[#F8FAFA] font-semibold text-[#111817]"
              >
                Next &rarr;
              </Link>
            ) : (
              <span className="px-3 py-1.5 rounded-lg border border-[#E3ECEA] bg-[#F8FAFA] text-[#9AA8A6]">
                Next &rarr;
              </span>
            )}
          </div>
        )}
      </div>
    </AdminPageShell>
  );
}
