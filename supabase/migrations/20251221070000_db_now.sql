-- ============================================================
-- Migración 007: db_now() — timestamp del servidor para que el
-- panel calcule períodos y aging sin Date.now() en el render.
-- ============================================================

create or replace function public.db_now()
returns timestamptz
language sql
stable
as $$
  select now();
$$;

revoke execute on function public.db_now() from public, anon;
grant execute on function public.db_now() to authenticated;
