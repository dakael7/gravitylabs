-- ============================================================
-- Migración 005: vista v_devices con estado de conexión
-- calculado en SQL (evita Date.now() en el render de Next).
-- ============================================================

create or replace view public.v_devices as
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
