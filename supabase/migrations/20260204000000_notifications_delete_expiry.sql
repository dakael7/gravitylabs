-- Borrado de notificaciones + dedupe atómico.
-- Antes no había política DELETE y el historial era imborrable.

create policy notifications_operator_delete on public.admin_notifications
  for delete to authenticated
  using (public.is_operator() and (operator_id is null or operator_id = auth.uid()));

-- Dedupe atómico: como máximo una notificación SIN LEER por dedupe_key.
-- Evita duplicados si dos escaneos corren en paralelo.
-- Primero eliminamos duplicados históricos (misma clave, ambas sin leer),
-- conservando la más reciente.
delete from public.admin_notifications a
using public.admin_notifications b
where a.dedupe_key is not null
  and a.dedupe_key = b.dedupe_key
  and a.read_at is null
  and b.read_at is null
  and a.created_at < b.created_at;

create unique index if not exists admin_notifications_dedupe_unread_uidx
  on public.admin_notifications (dedupe_key)
  where dedupe_key is not null and read_at is null;
