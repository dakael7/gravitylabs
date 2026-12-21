-- ============================================================
-- Migración 006: vistas con security_invoker para que aplique
-- el RLS de las tablas base, y revocar acceso anónimo.
-- ============================================================

create or replace view public.v_licenses
with (security_invoker = true) as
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

create or replace view public.v_devices
with (security_invoker = true) as
select
  d.*,
  p.name as product_name,
  p.code as product_code,
  l.license_key,
  l.expires_at as license_expires_at,
  l.status as license_status,
  c.name as client_name,
  c.rif as client_rif,
  case
    when d.status <> 'active' then 'inactive'
    when d.last_seen_at is null then 'offline'
    when d.last_seen_at > now() - make_interval(mins => coalesce((
      select (value #>> '{}')::int from public.settings where key = 'heartbeat_offline_minutes'
    ), 15)) then 'online'
    else 'offline'
  end as connection
from public.license_devices d
join public.licenses l on l.id = d.license_id
join public.clients c on c.id = l.client_id
join public.products p on p.id = d.product_id;

revoke all on public.v_licenses from anon;
revoke all on public.v_devices from anon;
grant select on public.v_licenses to authenticated;
grant select on public.v_devices to authenticated;
