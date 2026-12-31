-- Centro de notificaciones del panel admin.
-- operator_id NULL = visible para todos los operadores (broadcast).
create table if not exists public.admin_notifications (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  level text not null default 'info',        -- info | warn | critical
  title text not null,
  body text,
  link text,                                  -- ruta interna del panel
  dedupe_key text,                            -- evita spam: una notif sin leer por clave
  operator_id uuid references auth.users(id) on delete cascade,
  read_at timestamptz
);

create index if not exists admin_notifications_feed_idx
  on public.admin_notifications (created_at desc);
create index if not exists admin_notifications_dedupe_idx
  on public.admin_notifications (dedupe_key) where dedupe_key is not null;

alter table public.admin_notifications enable row level security;

create policy notifications_operator_read on public.admin_notifications
  for select to authenticated
  using (public.is_operator() and (operator_id is null or operator_id = auth.uid()));

create policy notifications_operator_insert on public.admin_notifications
  for insert to authenticated
  with check (public.is_operator());

create policy notifications_operator_update on public.admin_notifications
  for update to authenticated
  using (public.is_operator() and (operator_id is null or operator_id = auth.uid()))
  with check (public.is_operator() and (operator_id is null or operator_id = auth.uid()));

-- Sin delete: el historial se conserva.
