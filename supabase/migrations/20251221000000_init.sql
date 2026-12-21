-- ============================================================
-- Gravity Labs · Panel de Licencias VELVET
-- Esquema inicial: operadores, clientes, licencias, auditoría,
-- claves de API para validación y bucket de comprobantes.
-- ============================================================

create extension if not exists pgcrypto;

-- ------------------------------------------------------------
-- ENUMS
-- ------------------------------------------------------------
create type operator_role as enum ('admin', 'operator');
create type license_record_status as enum ('active', 'suspended', 'revoked');
create type payment_condition as enum ('cash', 'credit');
create type payment_status as enum ('paid', 'pending', 'overdue');
create type license_event_action as enum (
  'issued', 'renewed', 'extended', 'suspended', 'reactivated',
  'revoked', 'payment_registered', 'edited', 'client_created',
  'operator_created', 'api_key_created', 'api_key_revoked'
);

-- ------------------------------------------------------------
-- SETTINGS (parámetros operativos ajustables)
-- ------------------------------------------------------------
create table public.settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

insert into public.settings (key, value) values
  ('expiring_soon_days', '14'),
  ('validation_ttl_seconds', '300'),
  ('credit_default_days', '30'),
  ('renewal_extends_from_now', 'false');

-- ------------------------------------------------------------
-- OPERATORS (operadores del panel; 1:1 con auth.users)
-- ------------------------------------------------------------
create table public.operators (
  id         uuid primary key references auth.users (id) on delete cascade,
  email      text not null,
  full_name  text not null default '',
  role       operator_role not null default 'operator',
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Alta automática de operador al registrarse en auth.users
create or replace function public.handle_new_operator()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.operators (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'full_name', ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_operator();

-- ------------------------------------------------------------
-- CLIENTS
-- ------------------------------------------------------------
create table public.clients (
  id          uuid primary key default gen_random_uuid(),
  rif         text not null unique,
  name        text not null,
  legal_name  text,
  phone       text,
  email       text,
  address     text,
  fiscal_data jsonb not null default '{}'::jsonb,
  notes       text,
  active      boolean not null default true,
  created_by  uuid references public.operators (id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index clients_rif_idx on public.clients (rif);
create index clients_name_idx on public.clients using gin (to_tsvector('simple', name));

-- ------------------------------------------------------------
-- LICENSES
-- ------------------------------------------------------------
create table public.licenses (
  id                uuid primary key default gen_random_uuid(),
  license_key       text not null unique,
  client_id         uuid not null references public.clients (id),
  product           text not null default 'velvet-prices',
  duration_days     integer not null check (duration_days > 0),
  starts_at         timestamptz not null default now(),
  expires_at        timestamptz not null,
  payment_condition payment_condition not null,
  payment_status    payment_status not null default 'paid',
  amount            numeric(12,2),
  currency          text not null default 'USD',
  payment_due_at    timestamptz,
  payment_ref       text,
  attachment_path   text,
  max_consultants   integer check (max_consultants is null or max_consultants >= 0),
  max_assets        integer check (max_assets is null or max_assets >= 0),
  notes             text,
  status            license_record_status not null default 'active',
  renewed_from_id   uuid references public.licenses (id),
  created_by        uuid references public.operators (id),
  approved_by       uuid references public.operators (id),
  revoked_by        uuid references public.operators (id),
  revoke_reason     text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check (payment_condition <> 'credit' or payment_due_at is not null)
);

create index licenses_client_idx on public.licenses (client_id);
create index licenses_expires_idx on public.licenses (expires_at);
create index licenses_status_idx on public.licenses (status, payment_status);

-- ------------------------------------------------------------
-- LICENSE EVENTS (auditoría inmutable)
-- ------------------------------------------------------------
create table public.license_events (
  id            uuid primary key default gen_random_uuid(),
  license_id    uuid references public.licenses (id) on delete set null,
  client_id     uuid references public.clients (id) on delete set null,
  operator_id   uuid references public.operators (id),
  action        license_event_action not null,
  payload       jsonb not null default '{}'::jsonb,
  totp_verified boolean not null default false,
  created_at    timestamptz not null default now()
);

create index license_events_license_idx on public.license_events (license_id, created_at desc);
create index license_events_client_idx on public.license_events (client_id, created_at desc);

create or replace function public.license_events_immutable()
returns trigger
language plpgsql
as $$
begin
  raise exception 'license_events es inmutable';
end;
$$;

create trigger license_events_no_update
  before update or delete on public.license_events
  for each row execute function public.license_events_immutable();

-- ------------------------------------------------------------
-- API KEYS (consumidores de la API de validación, ej. VELVET Prices)
-- ------------------------------------------------------------
create table public.api_keys (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  key_prefix   text not null,
  key_hash     text not null unique,           -- sha256 hex de la clave
  scopes       text[] not null default '{license:read}',
  active       boolean not null default true,
  last_used_at timestamptz,
  created_by   uuid references public.operators (id),
  created_at   timestamptz not null default now()
);

-- ------------------------------------------------------------
-- FUNCIONES DE SEGURIDAD / HELPERS
-- ------------------------------------------------------------
create or replace function public.is_operator()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.operators o
    where o.id = auth.uid() and o.active
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.operators o
    where o.id = auth.uid() and o.active and o.role = 'admin'
  );
$$;

create or replace function public.current_operator_role()
returns operator_role
language sql
stable
security definer
set search_path = public
as $$
  select o.role from public.operators o where o.id = auth.uid();
$$;

-- Estado efectivo de una licencia (prioridad: revocada > suspendida >
-- vencida > pendiente de pago > por vencer > activa)
create or replace function public.license_effective_status(l public.licenses)
returns text
language sql
stable
as $$
  select case
    when l.status = 'revoked' then 'revoked'
    when l.status = 'suspended' then 'suspended'
    when l.expires_at < now() then 'expired'
    when l.payment_status in ('pending', 'overdue') then 'pending_payment'
    when l.expires_at <= now() + make_interval(days => coalesce((
      select (value #>> '{}')::int from public.settings where key = 'expiring_soon_days'
    ), 14)) then 'expiring_soon'
    else 'active'
  end;
$$;

create or replace view public.v_licenses as
select
  l.*,
  public.license_effective_status(l) as effective_status,
  ceil(extract(epoch from (l.expires_at - now())) / 86400)::int as days_remaining,
  c.rif as client_rif,
  c.name as client_name,
  coalesce(o.full_name, o.email) as created_by_name,
  coalesce(a.full_name, a.email) as approved_by_name
from public.licenses l
join public.clients c on c.id = l.client_id
left join public.operators o on o.id = l.created_by
left join public.operators a on a.id = l.approved_by;

-- ------------------------------------------------------------
-- RLS
-- ------------------------------------------------------------
alter table public.settings        enable row level security;
alter table public.operators       enable row level security;
alter table public.clients         enable row level security;
alter table public.licenses        enable row level security;
alter table public.license_events  enable row level security;
alter table public.api_keys        enable row level security;

-- settings: lectura para operadores, escritura solo admin
create policy settings_read on public.settings
  for select to authenticated using (public.is_operator());
create policy settings_admin_write on public.settings
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- operators: cada operador se lee a sí mismo; admin gestiona todos
create policy operators_read on public.operators
  for select to authenticated using (public.is_operator());
create policy operators_admin_write on public.operators
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy operators_self_update on public.operators
  for update to authenticated using (id = auth.uid())
  with check (id = auth.uid());

-- Impide que un operador no-admin cambie su propio rol, email o estado
create or replace function public.operators_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() = old.id and not public.is_admin() then
    if new.role is distinct from old.role
       or new.email is distinct from old.email
       or new.active is distinct from old.active then
      raise exception 'Solo un administrador puede modificar rol, email o estado';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger operators_guard_trg
  before update on public.operators
  for each row execute function public.operators_guard();

-- clients: CRUD para operadores activos
create policy clients_read on public.clients
  for select to authenticated using (public.is_operator());
create policy clients_insert on public.clients
  for insert to authenticated with check (public.is_operator());
create policy clients_update on public.clients
  for update to authenticated using (public.is_operator()) with check (public.is_operator());

-- licenses: lectura para operadores; escritura para operadores activos
-- (las acciones críticas además exigen aal2 verificado en la app)
create policy licenses_read on public.licenses
  for select to authenticated using (public.is_operator());
create policy licenses_insert on public.licenses
  for insert to authenticated with check (public.is_operator());
create policy licenses_update on public.licenses
  for update to authenticated using (public.is_operator()) with check (public.is_operator());

-- eventos: lectura para operadores; inserción solo con sesión de operador
create policy events_read on public.license_events
  for select to authenticated using (public.is_operator());
create policy events_insert on public.license_events
  for insert to authenticated with check (public.is_operator());

-- api_keys: solo admin
create policy api_keys_admin on public.api_keys
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- La vista hereda RLS de las tablas base en consultas directas;
-- para seguridad usamos security_invoker
alter view public.v_licenses set (security_invoker = on);

-- ------------------------------------------------------------
-- STORAGE: bucket privado para comprobantes de pago
-- ------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('comprobantes', 'comprobantes', false)
on conflict (id) do nothing;

create policy comprobantes_read on storage.objects
  for select to authenticated using (bucket_id = 'comprobantes' and public.is_operator());
create policy comprobantes_insert on storage.objects
  for insert to authenticated with check (bucket_id = 'comprobantes' and public.is_operator());
create policy comprobantes_delete on storage.objects
  for delete to authenticated using (bucket_id = 'comprobantes' and public.is_admin());
