-- Archivado de licencias inactivas (housekeeping, reversible).
-- archived_at NOT NULL = la licencia está archivada y no estorba en
-- las listas operativas; effective_status devuelve 'archived'.

alter type public.license_event_action add value if not exists 'archived';
alter type public.license_event_action add value if not exists 'unarchived';

alter table public.licenses
  add column if not exists archived_at     timestamptz,
  add column if not exists archived_by     uuid references public.operators (id),
  add column if not exists archive_reason  text;

create index if not exists licenses_archived_idx on public.licenses (archived_at)
  where archived_at is not null;

-- Estado efectivo: archivada tiene prioridad sobre todo lo demás.
create or replace function public.license_effective_status(l public.licenses)
returns text
language sql
stable
as $$
  select case
    when l.archived_at is not null then 'archived'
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

-- Recrear la vista para que incluya las nuevas columnas de licenses.
drop view if exists public.v_licenses;

create view public.v_licenses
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

revoke all on public.v_licenses from anon;
grant select on public.v_licenses to authenticated;
