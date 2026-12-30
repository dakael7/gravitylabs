-- =============================================================
-- CATÁLOGO DE DESCARGAS PÚBLICAS
-- Suites → Apps → Releases (builds por plataforma / versiones)
-- Lectura pública: solo suites publicadas con apps "published"
-- Escritura: operadores autenticados del panel admin
-- =============================================================

create table public.download_suites (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  tagline     text not null default '',
  sort_order  int  not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.download_apps (
  id          uuid primary key default gen_random_uuid(),
  suite_id    uuid not null references public.download_suites(id) on delete cascade,
  name        text not null,
  slug        text not null unique,
  tagline     text not null default '',
  category    text not null default '',
  icon_url    text,
  logo_url    text,
  status      text not null default 'available'
              check (status in ('available', 'beta', 'coming', 'lts')),
  visibility  text not null default 'draft'
              check (visibility in ('draft', 'published', 'archived')),
  sort_order  int  not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index download_apps_suite_idx on public.download_apps(suite_id, sort_order);

create table public.download_releases (
  id            uuid primary key default gen_random_uuid(),
  app_id        uuid not null references public.download_apps(id) on delete cascade,
  platform      text not null
                check (platform in ('windows', 'android', 'macos', 'linux', 'ios', 'web')),
  label         text not null default '',          -- "EXE", "APK", "x64"…
  format        text not null default '',          -- "EXE · x64", "APK"…
  version       text not null default '',          -- semver sin "v"
  channel       text not null default 'Descarga directa',
  file_url      text,                              -- URL pública del instalador (storage o externa)
  external      boolean not null default false,    -- true = enlace externo (tienda/web)
  button_label  text not null default 'Descargar',
  size_label    text,                              -- "12.4 MB" (se calcula al subir)
  size_bytes    bigint,
  checksum      text,                              -- SHA-256
  notes         text,                              -- changelog
  requirements  text,
  network       text,
  hardware      text,
  signed        boolean not null default false,
  is_active     boolean not null default true,     -- plataforma/build visible en el modal
  is_default    boolean not null default false,    -- versión activa del botón principal
  sort_order    int  not null default 0,
  published_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index download_releases_app_idx on public.download_releases(app_id, platform, is_active);

-- Un solo default por (app, plataforma)
create unique index download_releases_one_default
  on public.download_releases(app_id, platform)
  where is_default;

-- ------------------------------------------------------------
-- RLS
-- ------------------------------------------------------------
alter table public.download_suites   enable row level security;
alter table public.download_apps     enable row level security;
alter table public.download_releases enable row level security;

-- Público: solo lo publicado y con builds activos
create policy suites_public_read on public.download_suites
  for select to anon, authenticated
  using (exists (
    select 1 from public.download_apps a
    where a.suite_id = download_suites.id and a.visibility = 'published'
  ));

create policy apps_public_read on public.download_apps
  for select to anon, authenticated
  using (visibility = 'published');

create policy releases_public_read on public.download_releases
  for select to anon, authenticated
  using (
    is_active
    and exists (
      select 1 from public.download_apps a
      where a.id = download_releases.app_id and a.visibility = 'published'
    )
  );

-- Panel: lectura completa para operadores
create policy suites_operator_read on public.download_suites
  for select to authenticated using (public.is_operator());
create policy apps_operator_read on public.download_apps
  for select to authenticated using (public.is_operator());
create policy releases_operator_read on public.download_releases
  for select to authenticated using (public.is_operator());

-- Escritura: solo operadores (las server actions exigen auth del panel)
create policy suites_operator_write on public.download_suites
  for all to authenticated using (public.is_operator()) with check (public.is_operator());
create policy apps_operator_write on public.download_apps
  for all to authenticated using (public.is_operator()) with check (public.is_operator());
create policy releases_operator_write on public.download_releases
  for all to authenticated using (public.is_operator()) with check (public.is_operator());

-- ------------------------------------------------------------
-- STORAGE: bucket público para instaladores e íconos de descarga
-- ------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('descargas', 'descargas', true)
on conflict (id) do nothing;

create policy descargas_read on storage.objects
  for select to anon, authenticated using (bucket_id = 'descargas');
create policy descargas_write on storage.objects
  for insert to authenticated with check (bucket_id = 'descargas' and public.is_operator());
create policy descargas_update on storage.objects
  for update to authenticated using (bucket_id = 'descargas' and public.is_operator());
create policy descargas_delete on storage.objects
  for delete to authenticated using (bucket_id = 'descargas' and public.is_operator());

-- ------------------------------------------------------------
-- SEED: catálogo actual de la landing (VELVET)
-- ------------------------------------------------------------
insert into public.download_suites (name, tagline, sort_order) values
  ('VELVET', 'Suite de herramientas para tu negocio.', 0);

insert into public.download_apps
  (suite_id, name, slug, tagline, category, icon_url, logo_url, status, visibility, sort_order)
select s.id, v.name, v.slug, v.tagline, v.category, v.icon_url, v.logo_url, v.status, 'published', v.sort_order
from public.download_suites s
cross join (values
  ('VELVET Prices', 'velvet-prices', 'El consultor de precios que nunca se detiene.', 'Precios',
   '/brand/prices.png', '/brand/Prices-color.png', 'available', 0),
  ('Fleet Control', 'fleet-control', 'Controla todos tus dispositivos del ecosistema.', 'Gestión',
   null, null, 'available', 1)
) as v(name, slug, tagline, category, icon_url, logo_url, status, sort_order)
where s.name = 'VELVET';

insert into public.download_releases
  (app_id, platform, label, format, version, channel, file_url, external,
   button_label, size_label, checksum, notes, requirements, network, hardware,
   signed, is_active, is_default, published_at)
select a.id, r.platform, r.label, r.format, r.version, r.channel, r.file_url, r.external,
       r.button_label, r.size_label, r.checksum, r.notes, r.requirements, r.network,
       r.hardware, r.signed, true, true, now()
from public.download_apps a
cross join (values
  ('velvet-prices', 'android', 'APK', 'APK', '1.0.0', 'Descarga directa',
   '/downloads/velvet-prices-1.0.0.apk', false, 'Descargar APK', '73.7 MB', null, null, null,
   'LAN/Offline', 'PDA/Escáner', false),
  ('fleet-control', 'windows', 'EXE', 'EXE · x64', '1.0.0', 'Descarga directa',
   '/downloads/fleet-control-setup.exe', false, 'Descargar para Windows', null, null,
   null, null, null, null, true)
) as r(app_slug, platform, label, format, version, channel, file_url, external,
       button_label, size_label, checksum, notes, requirements, network, hardware, signed)
where a.slug = r.app_slug;
