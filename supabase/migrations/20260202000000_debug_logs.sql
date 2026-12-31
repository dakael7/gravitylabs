-- Panel de debug: registro de eventos de herramientas, APIs, DB y functions.
create table if not exists public.debug_logs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  operator_id uuid references auth.users(id) on delete set null,
  source text not null,           -- 'asistente' | 'blob-upload' | 'descargas' | 'cliente:uploads' | ...
  level text not null default 'info', -- 'debug' | 'info' | 'warn' | 'error'
  message text not null,
  meta jsonb
);

create index if not exists debug_logs_created_at_idx on public.debug_logs (created_at desc);
create index if not exists debug_logs_source_idx on public.debug_logs (source, created_at desc);

alter table public.debug_logs enable row level security;

-- Los operadores pueden leer el registro y añadir entradas
-- (las escrituras del servidor usan el JWT del operador).
create policy debug_logs_operator_read on public.debug_logs
  for select to authenticated using (public.is_operator());

create policy debug_logs_operator_insert on public.debug_logs
  for insert to authenticated with check (public.is_operator());

-- Sin políticas de update/delete: el log es append-only.
