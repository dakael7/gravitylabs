-- ============================================================
-- Migración 003: estado efectivo 'pending' (aprobación),
-- rol por defecto 'analyst', normalización de operadores
-- existentes y guard de licencias por rol.
-- ============================================================

-- Estado efectivo: pending (aprobación) tiene prioridad tras revoked/suspended
create or replace function public.license_effective_status(l public.licenses)
returns text
language sql
stable
as $$
  select case
    when l.status = 'revoked' then 'revoked'
    when l.status = 'suspended' then 'suspended'
    when l.status = 'pending' then 'pending'
    when l.expires_at < now() then 'expired'
    when l.payment_status in ('pending', 'overdue') then 'pending_payment'
    when l.expires_at <= now() + make_interval(days => coalesce((
      select (value #>> '{}')::int from public.settings where key = 'expiring_soon_days'
    ), 14)) then 'expiring_soon'
    else 'active'
  end;
$$;

-- Nuevos operadores (signup / invite) nacen como analistas;
-- el admin les sube el rol después.
alter table public.operators alter column role set default 'analyst';
update public.operators set role = 'analyst' where role = 'operator';

-- Guard: un no-admin no puede activar, aprobar, revocar, suspender
-- ni modificar vigencia/claves de una licencia. La app lo valida
-- también; esto es defensa en profundidad a nivel DB.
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
       or new.duration_days is distinct from old.duration_days then
      raise exception 'Solo un administrador puede modificar estado, vigencia o clave de una licencia';
    end if;
    return new;
  end if;

  return coalesce(new, old);
end;
$$;

drop trigger if exists licenses_guard_trg on public.licenses;
create trigger licenses_guard_trg
  before insert or update on public.licenses
  for each row execute function public.licenses_guard();
