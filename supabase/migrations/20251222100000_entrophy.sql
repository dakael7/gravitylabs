-- ============================================================
-- Entrophy: conversaciones persistentes + memoria del operador
-- + datos básicos del operador (nombre, apellido)
-- ============================================================

-- Datos básicos del operador (nombre/apellido; job_title ya existe)
alter table public.operators
  add column if not exists first_name text not null default '',
  add column if not exists last_name  text not null default '';

-- ------------------------------------------------------------
-- Conversaciones con Entrophy (privadas por operador)
-- ------------------------------------------------------------
create table public.entrophy_chats (
  id          uuid primary key default gen_random_uuid(),
  operator_id uuid not null references public.operators (id) on delete cascade,
  title       text not null default 'Nueva conversación',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index entrophy_chats_operator_idx on public.entrophy_chats (operator_id, updated_at desc);

create table public.entrophy_messages (
  id         uuid primary key default gen_random_uuid(),
  chat_id    uuid not null references public.entrophy_chats (id) on delete cascade,
  role       text not null check (role in ('user', 'assistant')),
  text       text not null,
  created_at timestamptz not null default now()
);

create index entrophy_messages_chat_idx on public.entrophy_messages (chat_id, created_at);

alter table public.entrophy_chats    enable row level security;
alter table public.entrophy_messages enable row level security;

create policy entrophy_chats_owner on public.entrophy_chats
  for all to authenticated
  using (operator_id = auth.uid())
  with check (operator_id = auth.uid() and public.is_operator());

create policy entrophy_messages_owner on public.entrophy_messages
  for all to authenticated
  using (exists (select 1 from public.entrophy_chats c
                 where c.id = chat_id and c.operator_id = auth.uid()))
  with check (exists (select 1 from public.entrophy_chats c
                      where c.id = chat_id and c.operator_id = auth.uid()));

-- ------------------------------------------------------------
-- Memoria de Entrophy por operador (clave/valor, upsert)
-- ------------------------------------------------------------
create table public.ai_memories (
  id          uuid primary key default gen_random_uuid(),
  operator_id uuid not null references public.operators (id) on delete cascade,
  key         text not null,
  value       text not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (operator_id, key)
);

alter table public.ai_memories enable row level security;

create policy ai_memories_owner on public.ai_memories
  for all to authenticated
  using (operator_id = auth.uid())
  with check (operator_id = auth.uid() and public.is_operator());
