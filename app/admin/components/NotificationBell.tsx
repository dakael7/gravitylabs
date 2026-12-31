'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Bell, CheckCheck, Trash2 } from 'lucide-react';
import {
  getNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  deleteNotificationAction,
  clearReadNotificationsAction,
  type NotificationItem,
} from '../notifications-actions';

const LEVEL_DOT: Record<string, string> = {
  info: 'bg-indigo-400',
  warn: 'bg-amber-400',
  critical: 'bg-red-400',
};

function timeAgo(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return 'ahora';
  if (m < 60) return `hace ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `hace ${h} h`;
  return `hace ${Math.floor(h / 24)} d`;
}

export function NotificationBell() {
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);
  const ref = useRef<HTMLDivElement>(null);

  const applyData = useCallback((data: { items: NotificationItem[]; unread: number }) => {
    setItems(data.items);
    setUnread(data.unread);
  }, []);

  const refresh = useCallback(async () => {
    try {
      applyData(await getNotifications());
    } catch {
      // Sin sesión o error: silencioso.
    }
  }, [applyData]);

  // Poll cada 60s + al montar. Los setState ocurren en el .then async.
  useEffect(() => {
    let alive = true;
    const load = () => {
      getNotifications()
        .then((d) => {
          if (alive) applyData(d);
        })
        .catch(() => {});
    };
    load();
    const t = setInterval(load, 60_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [applyData]);

  // Cerrar al hacer clic fuera
  useEffect(() => {
    function onDown(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  async function onItem(item: NotificationItem) {
    if (!item.read_at) {
      setItems((l) => l.map((x) => (x.id === item.id ? { ...x, read_at: new Date().toISOString() } : x)));
      setUnread((u) => Math.max(0, u - 1));
      void markNotificationRead(item.id);
    }
    if (item.link) {
      setOpen(false);
      router.push(item.link);
    }
  }

  async function onMarkAll() {
    setItems((l) => l.map((x) => ({ ...x, read_at: x.read_at ?? new Date().toISOString() })));
    setUnread(0);
    void markAllNotificationsRead();
  }

  function onDelete(item: NotificationItem) {
    setItems((l) => l.filter((x) => x.id !== item.id));
    if (!item.read_at) setUnread((u) => Math.max(0, u - 1));
    void deleteNotificationAction(item.id).catch(() => refresh());
  }

  function onClearRead() {
    setItems((l) => l.filter((x) => !x.read_at));
    void clearReadNotificationsAction().catch(() => refresh());
  }

  // En la página dedicada de Entrophy la campana estorbaría el header del chat.
  if (pathname === '/admin/asistente') return null;

  return (
    <div ref={ref} className="fixed right-4 top-4 z-30 lg:right-10">
      <button
        type="button"
        onClick={() => {
          setOpen((o) => !o);
          void refresh();
        }}
        aria-label="Notificaciones"
        className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-space-border bg-space-deep/70 text-muted backdrop-blur transition-colors hover:text-bone"
      >
        <Bell size={16} />
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-bold text-white">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-11 z-50 w-[340px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-space-border bg-space-deep/95 shadow-2xl backdrop-blur-xl">
          <div className="flex items-center justify-between border-b border-space-border px-4 py-2.5">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted">
              Notificaciones{unread > 0 ? ` · ${unread} nuevas` : ''}
            </p>
            <div className="flex items-center gap-3">
              {items.some((n) => n.read_at) && (
                <button
                  type="button"
                  onClick={onClearRead}
                  title="Borrar notificaciones leídas"
                  className="flex items-center gap-1 text-[11px] text-muted hover:text-red-300"
                >
                  <Trash2 size={12} /> Borrar leídas
                </button>
              )}
              {unread > 0 && (
                <button
                  type="button"
                  onClick={onMarkAll}
                  className="flex items-center gap-1 text-[11px] text-indigo-300 hover:text-indigo-200"
                >
                  <CheckCheck size={12} /> Marcar todas
                </button>
              )}
            </div>
          </div>
          <div className="max-h-[380px] overflow-y-auto">
            {items.length === 0 && (
              <p className="p-4 text-xs text-muted">Sin notificaciones por ahora.</p>
            )}
            {items.map((n) => (
              <div
                key={n.id}
                role="button"
                tabIndex={0}
                onClick={() => onItem(n)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') onItem(n);
                }}
                className={`group flex w-full cursor-pointer items-start gap-3 border-b border-space-border/50 px-4 py-3 text-left transition-colors hover:bg-white/[0.03] ${
                  n.read_at ? 'opacity-55' : ''
                }`}
              >
                <span
                  className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${LEVEL_DOT[n.level] ?? LEVEL_DOT.info}`}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium text-bone">{n.title}</span>
                  {n.body && (
                    <span className="mt-0.5 block text-[11px] leading-snug text-muted">{n.body}</span>
                  )}
                  <span className="mt-1 block text-[10px] text-muted/70">{timeAgo(n.created_at)}</span>
                </span>
                {!n.read_at && <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-400" />}
                <button
                  type="button"
                  aria-label="Eliminar notificación"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDelete(n);
                  }}
                  className="mt-0.5 shrink-0 rounded p-0.5 text-muted/50 opacity-0 transition-opacity hover:text-red-300 group-hover:opacity-100"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
