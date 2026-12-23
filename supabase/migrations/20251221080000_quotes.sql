-- ============================================================
-- Gravity Labs · Módulo de Cotizaciones
-- quotes + quote_items + quote_events + vista v_quotes.
-- Deja el terreno listo para el futuro panel de facturación
-- (quotes.invoice_id queda como enlace reservado).
-- ============================================================

create type public.quote_status as enum ('draft', 'sent', 'won', 'lost');
create type public.quote_event_action as enum ('created', 'sent', 'won', 'lost', 'edited');

-- Correlativo COT-0001, COT-0002, ...
create sequence public.quote_number_seq;

insert into public.settings (key, value) values
  ('quote_expiring_soon_days', '3'),
  ('quote_default_validity_days', '15')
on conflict (key) do nothing;

-- ------------------------------------------------------------
-- QUOTES
-- ------------------------------------------------------------
create table public.quotes (
  id              uuid primary key default gen_random_uuid(),
  quote_number    text not null unique
                  default ('COT-' || lpad(nextval('public.quote_number_seq')::text, 4, '0')),
  -- Cliente registrado O prospecto libre (aún no es cliente)
  client_id       uuid references public.clients (id),
  prospect_name   text,
  prospect_rif    text,
  prospect_email  text,
  prospect_phone  text,
  status          public.quote_status not null default 'draft',
  currency        text not null default 'USD',
  tax_rate        numeric(5,2) not null default 16 check (tax_rate >= 0 and tax_rate <= 100),
  validity_days   integer not null default 15 check (validity_days > 0),
  issued_at       timestamptz not null default now(),
  valid_until     timestamptz not null,
  subtotal        numeric(12,2) not null default 0,
  tax_amount      numeric(12,2) not null default 0,
  total           numeric(12,2) not null default 0,
  notes           text,
  internal_notes  text,
  -- Flujo comercial
  created_by      uuid references public.operators (id),
  sent_at         timestamptz,
  sent_by         uuid references public.operators (id),
  closed_by       uuid references public.operators (id),
  closed_at       timestamptz,
  close_reason    text,
  invoice_id      uuid,  -- reservado: futuro panel de facturación virtual
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (valid_until > issued_at),
  check (client_id is not null or prospect_name is not null)
);

create index quotes_client_idx on public.quotes (client_id);
create index quotes_status_idx on public.quotes (status);
create index quotes_valid_until_idx on public.quotes (valid_until);

-- ------------------------------------------------------------
-- QUOTE ITEMS (líneas: producto del catálogo o texto libre)
-- ------------------------------------------------------------
create table public.quote_items (
  id           uuid primary key default gen_random_uuid(),
  quote_id     uuid not null references public.quotes (id) on delete cascade,
  product_id   uuid references public.products (id),
  description  text not null,
  quantity     numeric(10,2) not null default 1 check (quantity > 0),
  unit_price   numeric(12,2) not null default 0 check (unit_price >= 0),
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now()
);

create index quote_items_quote_idx on public.quote_items (quote_id);

-- ------------------------------------------------------------
-- QUOTE EVENTS (auditoría inmutable)
-- ------------------------------------------------------------
create table public.quote_events (
  id          uuid primary key default gen_random_uuid(),
  quote_id    uuid references public.quotes (id) on delete cascade,
  operator_id uuid references public.operators (id),
  action      public.quote_event_action not null,
  payload     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);

create index quote_events_quote_idx on public.quote_events (quote_id, created_at desc);

create or replace function public.quote_events_immutable()
returns trigger
language plpgsql
as $$
begin
  raise exception 'quote_events es inmutable';
end;
$$;

create trigger quote_events_no_update
  before update or delete on public.quote_events
  for each row execute function public.quote_events_immutable();

-- ------------------------------------------------------------
-- GUARD: solo admin puede cerrar (won/lost) una cotización
-- ------------------------------------------------------------
create or replace function public.quotes_guard()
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
       and (new.status in ('won', 'lost')
            or new.closed_by is not null
            or new.closed_at is not null
            or new.invoice_id is not null) then
      raise exception 'Solo un administrador puede cerrar cotizaciones';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if public.is_admin() then
      return new;
    end if;
    if new.status in ('won', 'lost')
       and old.status is distinct from new.status then
      raise exception 'Solo un administrador puede marcar una cotización como ganada o perdida';
    end if;
    if new.closed_by is distinct from old.closed_by
       or new.closed_at is distinct from old.closed_at
       or new.invoice_id is distinct from old.invoice_id then
      raise exception 'Solo un administrador puede modificar el cierre de una cotización';
    end if;
    return new;
  end if;

  return coalesce(new, old);
end;
$$;

create trigger quotes_guard_trg
  before insert or update on public.quotes
  for each row execute function public.quotes_guard();

-- ------------------------------------------------------------
-- VISTA v_quotes: datos de cliente + estado efectivo
-- ------------------------------------------------------------
create or replace view public.v_quotes
with (security_invoker = true) as
select
  q.*,
  c.name           as client_name,
  c.rif            as client_rif,
  c.legal_name     as client_legal_name,
  ob.full_name     as created_by_name,
  sb.full_name     as sent_by_name,
  cb.full_name     as closed_by_name,
  case
    when q.status in ('won', 'lost') then q.status::text
    when q.status = 'draft'          then 'draft'
    when q.valid_until < now()       then 'expired'
    when q.valid_until < now() + make_interval(days => coalesce(
           (select (s.value#>>'{}')::int from public.settings s where s.key = 'quote_expiring_soon_days'), 3))
                                      then 'expiring_soon'
    else 'sent'
  end as effective_status,
  greatest(0, ceil(extract(epoch from (q.valid_until - now())) / 86400))::int as days_to_expiry
from public.quotes q
left join public.clients   c  on c.id  = q.client_id
left join public.operators ob on ob.id = q.created_by
left join public.operators sb on sb.id = q.sent_by
left join public.operators cb on cb.id = q.closed_by;

grant select on public.v_quotes to authenticated;

-- ------------------------------------------------------------
-- RLS
-- ------------------------------------------------------------
alter table public.quotes       enable row level security;
alter table public.quote_items  enable row level security;
alter table public.quote_events enable row level security;

create policy quotes_read on public.quotes
  for select to authenticated using (public.is_operator());
create policy quotes_insert on public.quotes
  for insert to authenticated with check (public.is_operator());
create policy quotes_update on public.quotes
  for update to authenticated using (public.is_operator()) with check (public.is_operator());
create policy quotes_delete_admin on public.quotes
  for delete to authenticated using (public.is_admin());

create policy quote_items_read on public.quote_items
  for select to authenticated using (public.is_operator());
create policy quote_items_insert on public.quote_items
  for insert to authenticated with check (public.is_operator());
create policy quote_items_update on public.quote_items
  for update to authenticated using (public.is_operator()) with check (public.is_operator());
create policy quote_items_delete on public.quote_items
  for delete to authenticated using (public.is_operator());

create policy quote_events_read on public.quote_events
  for select to authenticated using (public.is_operator());
create policy quote_events_insert on public.quote_events
  for insert to authenticated with check (public.is_operator());

-- La secuencia del correlativo la usa el default de la columna
-- con los privilegios del usuario que inserta.
grant usage on sequence public.quote_number_seq to authenticated;
