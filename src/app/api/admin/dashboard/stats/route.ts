import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth/session';
import { getAdminDashboardStats } from '@/lib/db';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

/**
 * GET /api/admin/dashboard/stats
 * Secure administrative endpoint for real-time dashboard updates.
 * Strictly verifies admin / instructor session authorization before querying PostgreSQL.
 */
export async function GET() {
  try {
    const session = await getSession();

    if (!session) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: Authentication session required.' },
        { status: 401 }
      );
    }

    if (session.user.role !== 'admin') {
      return NextResponse.json(
        { success: false, error: 'Forbidden: Super administrative privileges required.' },
        { status: 403 }
      );
    }

    const stats = await getAdminDashboardStats();

    return NextResponse.json(
      {
        success: true,
        timestamp: new Date().toISOString(),
        stats,
      },
      {
        status: 200,
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
          Pragma: 'no-cache',
          Expires: '0',
        },
      }
    );
  } catch (error) {
    console.error('Error fetching admin dashboard stats:', error);
    return NextResponse.json(
      { success: false, error: 'Internal Server Error: Failed to retrieve dashboard metrics.' },
      { status: 500 }
    );
  }
}
