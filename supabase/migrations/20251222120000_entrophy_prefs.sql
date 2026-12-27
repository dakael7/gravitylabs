-- Preferencias de personalización de Entrophy por operador.
-- Una fila por operador; RLS: cada quien solo ve/edita la suya.
create table if not exists public.entrophy_prefs (
  operator_id         uuid primary key references public.operators (id) on delete cascade,
  assistant_name      text not null default 'Entrophy',
  tone                text not null default 'profesional' check (tone in ('profesional', 'cercano', 'formal', 'casual')),
  verbosity           text not null default 'equilibrada' check (verbosity in ('concisa', 'equilibrada', 'detallada')),
  custom_instructions text not null default '',
  feedback_mode       boolean not null default false,
  updated_at          timestamptz not null default now()
);

alter table public.entrophy_prefs enable row level security;

create policy entrophy_prefs_owner on public.entrophy_prefs
  for all using (operator_id = auth.uid())
  with check (operator_id = auth.uid());

grant select, insert, update, delete on public.entrophy_prefs to authenticated;
