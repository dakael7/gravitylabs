'use server';

import { requireOperator } from './actions';
import {
  listNotifications,
  markAllRead,
  markRead,
  scanOperationalAlerts,
  unreadCount,
  deleteNotification,
  deleteReadNotifications,
  purgeOldNotifications,
} from './lib/notifications';

export interface NotificationItem {
  id: string;
  created_at: string;
  level: string;
  title: string;
  body: string | null;
  link: string | null;
  read_at: string | null;
}

// Devuelve notificaciones + unread y dispara el escaneo de alertas
// operativas (deduplicado: no genera spam si ya hay una sin leer).
export async function getNotifications() {
  const { supabase } = await requireOperator();
  await scanOperationalAlerts(supabase).catch(() => {});
  await purgeOldNotifications(supabase).catch(() => {});
  const [items, unread] = await Promise.all([
    listNotifications(supabase, 50),
    unreadCount(supabase),
  ]);
  return { items: items as NotificationItem[], unread };
}

export async function markNotificationRead(id: string) {
  const { supabase } = await requireOperator();
  await markRead(supabase, id);
}

export async function markAllNotificationsRead() {
  const { supabase } = await requireOperator();
  await markAllRead(supabase);
}

export async function deleteNotificationAction(id: string) {
  const { supabase } = await requireOperator();
  await deleteNotification(supabase, id);
}

export async function clearReadNotificationsAction() {
  const { supabase } = await requireOperator();
  await deleteReadNotifications(supabase);
}
