-- Analítica pública de descargas: eventos anónimos de clicks en
-- "Descargar" de la landing. Solo ids/slugs, sin datos personales.
create table if not exists public.download_events (
  id          uuid primary key default gen_random_uuid(),
  app_slug    text not null,
  release_key text,
  platform    text,
  created_at  timestamptz not null default now()
);

create index if not exists download_events_app_idx
  on public.download_events (app_slug, created_at desc);
create index if not exists download_events_created_idx
  on public.download_events (created_at desc);

alter table public.download_events enable row level security;

-- Insert libre (visitantes anónimos) y lectura pública de agregados.
create policy download_events_public_insert on public.download_events
  for insert to anon, authenticated
  with check (true);

create policy download_events_public_read on public.download_events
  for select to anon, authenticated
  using (true);
