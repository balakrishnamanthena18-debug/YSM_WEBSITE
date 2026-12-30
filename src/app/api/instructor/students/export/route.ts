import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth/session';
import { getInstructorStudentsPage } from '@/lib/instructor/instructor-queries';
import { formatIstDateTime } from '@/lib/payments/format-ist';

export const dynamic = 'force-dynamic';

/** Neutralize spreadsheet formula injection and RFC-4180 quote values. */
function csvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }
  if (session.user.role !== 'instructor' && session.user.role !== 'admin') {
    return NextResponse.json({ error: 'Instructor or administrator access required.' }, { status: 403 });
  }

  const sp = req.nextUrl.searchParams;
  const pageData = await getInstructorStudentsPage(session.user.id, session.user.role, {
    search: sp.get('search') || undefined,
    courseId: sp.get('courseId') || undefined,
    status: sp.get('status') || undefined,
    below80Only: sp.get('below80') === '1',
    page: 1,
    pageSize: 50,
  });

  // Strictly NO email, phone, payment, order, refund, or auth fields exported!
  const headers = [
    'Student Name',
    'Course',
    'Batch',
    'Enrollment Status',
    'Completion (%)',
    'Last Learning Activity (IST)',
  ];

  const lines: string[] = [headers.map(csvCell).join(',')];
  for (const row of pageData.items) {
    lines.push(
      [
        row.studentName,
        row.courseTitle,
        row.batchTitle || 'Self-Paced',
        row.status,
        row.completionPercentage,
        formatIstDateTime(row.lastAccessedAt),
      ]
        .map(csvCell)
        .join(',')
    );
  }

  const csvBody = `\uFEFF${lines.join('\r\n')}`;
  const stamp = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

  return new NextResponse(csvBody, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="YSM-Instructor-Student-Progress-${stamp}.csv"`,
      'Cache-Control': 'private, no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
      'X-Export-Total-Matched': String(pageData.total),
      'X-Export-Rows-Included': String(pageData.items.length),
    },
  });
}
