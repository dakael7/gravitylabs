-- ============================================================
-- Migración 004: catálogo de productos (softwares), binding
-- licencia↔dispositivo y heartbeat.
--
-- Reglas de negocio:
--  · Cada licencia pertenece a UN producto (software).
--  · Cada licencia admite max_devices dispositivos (default 1).
--  · Un device_id solo puede tener UNA licencia activa a la vez
--    (índice único parcial), sin importar el software.
--  · Las escrituras en license_devices las hace solo la edge
--    function con service_role; el panel solo lee.
-- ============================================================

-- ------------------------------------------------------------
-- PRODUCTS (catálogo de softwares licenciables)
-- ------------------------------------------------------------
create table public.products (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,               -- 'velvet-prices'
  name        text not null,                      -- 'VELVET Prices'
  description text,
  version     text,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

insert into public.products (code, name, description, version) values
  ('velvet-prices', 'VELVET Prices', 'Precios y datos de mercado del ecosistema VELVET', '1.0')
on conflict (code) do nothing;

-- ------------------------------------------------------------
-- LICENSES: producto + dispositivos configurables
-- ------------------------------------------------------------
alter table public.licenses
  add column if not exists product_id uuid references public.products (id),
  add column if not exists max_devices integer not null default 1
    check (max_devices > 0);

update public.licenses l
set product_id = p.id
from public.products p
where l.product_id is null and p.code = 'velvet-prices';

-- El texto `product` queda como nombre visible sincronizado
update public.licenses l
set product = p.name
from public.products p
where l.product_id = p.id and l.product is distinct from p.name;

create index if not exists licenses_product_idx on public.licenses (product_id);

-- Un analista no puede cambiar producto ni cupo de dispositivos
create or replace function public.licenses_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- service_role / procesos internos (sin uid) pasan directo
  if auth.uid() is null then
    return coalesce(new, old);
  end if;

  if tg_op = 'INSERT' then
    if not public.is_admin()
       and (new.status <> 'pending' or new.approved_by is not null) then
      raise exception 'Los analistas solo pueden registrar licencias pendientes de aprobación';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if public.is_admin() then
      return new;
    end if;
    -- Campos que un analista no puede tocar
    if new.status is distinct from old.status
       or new.approved_by is distinct from old.approved_by
       or new.revoked_by is distinct from old.revoked_by
       or new.revoke_reason is distinct from old.revoke_reason
       or new.expires_at is distinct from old.expires_at
       or new.license_key is distinct from old.license_key
       or new.client_id is distinct from old.client_id
       or new.duration_days is distinct from old.duration_days
       or new.product_id is distinct from old.product_id
       or new.max_devices is distinct from old.max_devices then
      raise exception 'Solo un administrador puede modificar estado, vigencia, clave o límites de una licencia';
    end if;
    return new;
  end if;

  return coalesce(new, old);
end;
$$;

-- ------------------------------------------------------------
-- LICENSE DEVICES (activaciones + heartbeat)
-- ------------------------------------------------------------
create type public.device_status as enum ('active', 'inactive');

create table public.license_devices (
  id                uuid primary key default gen_random_uuid(),
  license_id        uuid not null references public.licenses (id) on delete cascade,
  product_id        uuid not null references public.products (id),
  device_id         text not null,               -- fingerprint / HWID del equipo
  device_name       text,
  status            device_status not null default 'active',
  activated_at      timestamptz not null default now(),
  last_seen_at      timestamptz,
  deactivated_at    timestamptz,
  deactivate_reason text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (license_id, device_id)
);

-- REGLA CLAVE: un dispositivo solo puede tener UNA licencia
-- activa simultáneamente, sea del software que sea.
create unique index license_devices_one_active_per_device
  on public.license_devices (device_id)
  where status = 'active';

create index license_devices_license_idx on public.license_devices (license_id);
create index license_devices_seen_idx on public.license_devices (last_seen_at desc);

-- ------------------------------------------------------------
-- Eventos de dispositivo en la auditoría
-- ------------------------------------------------------------
alter type public.license_event_action add value if not exists 'device_activated';
alter type public.license_event_action add value if not exists 'device_deactivated';

-- ------------------------------------------------------------
-- Settings: umbral para considerar un dispositivo "offline"
-- ------------------------------------------------------------
insert into public.settings (key, value) values ('heartbeat_offline_minutes', '15')
on conflict (key) do nothing;

-- ------------------------------------------------------------
-- Vista v_licenses: agregar nombre del producto.
-- Se recrea (drop + create) porque licenses ganó columnas y
-- CREATE OR REPLACE no permite reordenar las de l.*.
-- ------------------------------------------------------------
drop view if exists public.v_licenses;

create view public.v_licenses as
select
  l.*,
  public.license_effective_status(l) as effective_status,
  ceil(extract(epoch from (l.expires_at - now())) / 86400)::int as days_remaining,
  c.rif as client_rif,
  c.name as client_name,
  coalesce(o.full_name, o.email) as created_by_name,
  coalesce(a.full_name, a.email) as approved_by_name,
  p.name as product_name
from public.licenses l
join public.clients c on c.id = l.client_id
left join public.operators o on o.id = l.created_by
left join public.operators a on a.id = l.approved_by
left join public.products p on p.id = l.product_id;

-- ------------------------------------------------------------
-- RLS
-- ------------------------------------------------------------
alter table public.products enable row level security;
alter table public.license_devices enable row level security;

-- products: lectura para operadores, escritura solo admin
create policy products_read on public.products
  for select to authenticated using (public.is_operator());
create policy products_admin_write on public.products
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- license_devices: solo lectura para operadores.
-- Las altas/bajas las hace la edge function con service_role.
create policy license_devices_read on public.license_devices
  for select to authenticated using (public.is_operator());
