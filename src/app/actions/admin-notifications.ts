'use server';

import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/auth/authorization';
import {
  markAdminNotificationRead,
  markAllAdminNotificationsRead,
} from '@/lib/notifications/admin-notifications';

export async function markAdminNotificationReadAction(id: string) {
  await requireAdmin();
  const ok = await markAdminNotificationRead(id);
  revalidatePath('/admin/notifications');
  return { success: ok };
}

export async function markAllAdminNotificationsReadAction() {
  await requireAdmin();
  const ok = await markAllAdminNotificationsRead();
  revalidatePath('/admin/notifications');
  return { success: ok };
}
