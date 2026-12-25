import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth/session';
import {
  getAcquisitionAndPaymentOverview,
  type LifecycleFilterParams,
} from '@/lib/admin/lifecycle-analytics';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }
  if (session.user.role !== 'admin') {
    return NextResponse.json({ error: 'Administrator access required.' }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const filters: LifecycleFilterParams = {
    datePreset: (searchParams.get('datePreset') as LifecycleFilterParams['datePreset']) || 'all',
    fromDate: searchParams.get('fromDate') || undefined,
    toDate: searchParams.get('toDate') || undefined,
    courseId: searchParams.get('courseId') || undefined,
    paymentStatus: searchParams.get('paymentStatus') || undefined,
    registrationStatus: searchParams.get('registrationStatus') || undefined,
  };

  const overview = await getAcquisitionAndPaymentOverview(filters);
  return NextResponse.json({ success: true, overview });
}
