import type { SupabaseClient } from '@supabase/supabase-js';
import { createClient } from '@/app/lib/supabase/server';

// ============================================================
// CENTRO DE NOTIFICACIONES (servidor)
// notify() es fire-and-forget: nunca lanza errores.
// ============================================================

export type NotificationLevel = 'info' | 'warn' | 'critical';

export interface NotifyInput {
  level?: NotificationLevel;
  title: string;
  body?: string;
  link?: string;
  dedupeKey?: string;
  operatorId?: string | null; // null/undefined = broadcast a todos
}

export async function notify(input: NotifyInput) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (input.dedupeKey) {
      // Dedupe con ventana: las alertas de estado (alert:*) representan una
      // condición persistente — una por semana basta. El resto (health, etc.)
      // usa 24h. Sin esto, marcarla como leída hacía que el siguiente
      // escaneo la volviera a crear (parecía que "se duplicaba").
      const windowMs = input.dedupeKey.startsWith('alert:') ? 7 * 864e5 : 864e5;
      const since = new Date(Date.now() - windowMs).toISOString();
      const { data: existing } = await supabase
        .from('admin_notifications')
        .select('id')
        .eq('dedupe_key', input.dedupeKey)
        .gte('created_at', since)
        .limit(1);
      if (existing?.length) return;
    }

    await supabase.from('admin_notifications').insert({
      level: input.level ?? 'info',
      title: input.title.slice(0, 200),
      body: input.body?.slice(0, 1000) ?? null,
      link: input.link ?? null,
      dedupe_key: input.dedupeKey ?? null,
      operator_id: input.operatorId ?? user?.id ?? null,
    });
  } catch {
    // El logging/notificación nunca debe romper el flujo.
  }
}

export async function listNotifications(supabase: SupabaseClient, limit = 50) {
  const { data, error } = await supabase
    .from('admin_notifications')
    .select('id, created_at, level, title, body, link, read_at')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function unreadCount(supabase: SupabaseClient) {
  const { count, error } = await supabase
    .from('admin_notifications')
    .select('id', { count: 'exact', head: true })
    .is('read_at', null);
  if (error) throw new Error(error.message);
  return count ?? 0;
}

export async function markRead(supabase: SupabaseClient, id: string) {
  const { error } = await supabase
    .from('admin_notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('id', id)
    .is('read_at', null);
  if (error) throw new Error(error.message);
}

export async function markAllRead(supabase: SupabaseClient) {
  const { error } = await supabase
    .from('admin_notifications')
    .update({ read_at: new Date().toISOString() })
    .is('read_at', null);
  if (error) throw new Error(error.message);
}

export async function deleteNotification(supabase: SupabaseClient, id: string) {
  const { error } = await supabase.from('admin_notifications').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

export async function deleteReadNotifications(supabase: SupabaseClient) {
  const { error } = await supabase
    .from('admin_notifications')
    .delete()
    .not('read_at', 'is', null);
  if (error) throw new Error(error.message);
}

// Expiración: las leídas se conservan 30 días; cualquier notificación
// (incluso sin leer) expira a los 90 días para no acumular historial.
export async function purgeOldNotifications(supabase: SupabaseClient) {
  const readCutoff = new Date(Date.now() - 30 * 864e5).toISOString();
  const anyCutoff = new Date(Date.now() - 90 * 864e5).toISOString();
  await supabase
    .from('admin_notifications')
    .delete()
    .or(`read_at.lt.${readCutoff},created_at.lt.${anyCutoff}`);
}

// ---------------------------------------------------------------
// ESCANEO DE ALERTAS OPERATIVAS
// Genera notificaciones deduplicadas a partir del estado real
// del negocio: licencias, cotizaciones y fallos recientes.
// ---------------------------------------------------------------

export async function scanOperationalAlerts(supabase: SupabaseClient) {
  const results: string[] = [];

  // Licencias pendientes de aprobación (emitidas por analistas)
  const { count: pendingLic } = await supabase
    .from('v_licenses')
    .select('id', { count: 'exact', head: true })
    .eq('effective_status', 'pending');
  if (pendingLic && pendingLic > 0) {
    await notify({
      level: 'warn',
      title: `${pendingLic} licencia(s) pendiente(s) de aprobación`,
      body: 'Un analista emitió licencias que requieren aprobación de un administrador.',
      link: '/admin/licencias',
      dedupeKey: 'alert:licenses_pending',
    });
    results.push('licenses_pending');
  }

  // Licencias próximas a vencer
  const { count: expiring } = await supabase
    .from('v_licenses')
    .select('id', { count: 'exact', head: true })
    .eq('effective_status', 'expiring_soon');
  if (expiring && expiring > 0) {
    await notify({
      level: 'warn',
      title: `${expiring} licencia(s) vencen en menos de 7 días`,
      body: 'Conviene gestionar renovaciones o avisar a los clientes.',
      link: '/admin/cobranza',
      dedupeKey: 'alert:licenses_expiring_7d',
    });
    results.push('licenses_expiring');
  }

  // Cotizaciones enviadas próximas a vencer
  const { count: expiringQuotes } = await supabase
    .from('v_quotes')
    .select('id', { count: 'exact', head: true })
    .eq('effective_status', 'expiring_soon');
  if (expiringQuotes && expiringQuotes > 0) {
    await notify({
      level: 'info',
      title: `${expiringQuotes} cotización(es) por vencer`,
      link: '/admin/cotizaciones',
      dedupeKey: 'alert:quotes_expiring',
    });
    results.push('quotes_expiring');
  }

  // Fallos de subida en las últimas 24h (debug_logs)
  const since = new Date(Date.now() - 864e5).toISOString();
  const { count: uploadErrors } = await supabase
    .from('debug_logs')
    .select('id', { count: 'exact', head: true })
    .eq('source', 'cliente:uploads')
    .eq('level', 'error')
    .gte('created_at', since);
  if (uploadErrors && uploadErrors > 0) {
    await notify({
      level: 'critical',
      title: `${uploadErrors} subida(s) de archivos fallaron en 24h`,
      body: 'Revisa los eventos en el panel de debug (fuente cliente:uploads).',
      link: '/admin/debug',
      dedupeKey: 'alert:upload_errors_24h',
    });
    results.push('upload_errors');
  }

  // Apps de descargas en borrador (recordatorio de publicación)
  const { count: draftApps } = await supabase
    .from('download_apps')
    .select('id', { count: 'exact', head: true })
    .eq('visibility', 'draft');
  if (draftApps && draftApps > 0) {
    await notify({
      level: 'info',
      title: `${draftApps} app(s) de descargas en borrador`,
      body: 'No son visibles en el modal público hasta publicarlas.',
      link: '/admin/descargas',
      dedupeKey: 'alert:downloads_draft',
    });
    results.push('downloads_draft');
  }

  return results;
}
