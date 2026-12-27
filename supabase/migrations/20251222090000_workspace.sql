-- ============================================================
-- Gravity Labs · Workspace colaborativo
-- Chats, cuadernos y notas entre operadores.
-- Todo es privado por defecto; se comparte por membresía o
-- por permiso explícito (nota: viewer/commenter/editor).
-- ============================================================

-- ------------------------------------------------------------
-- CHATS (1:1 o grupales; name NULL = directo)
-- ------------------------------------------------------------
create table public.chats (
  id         uuid primary key default gen_random_uuid(),
  name       text,
  created_by uuid not null references public.operators (id),
  created_at timestamptz not null default now()
);

create table public.chat_members (
  chat_id      uuid not null references public.chats (id) on delete cascade,
  operator_id  uuid not null references public.operators (id) on delete cascade,
  last_read_at timestamptz,
  joined_at    timestamptz not null default now(),
  primary key (chat_id, operator_id)
);

create table public.chat_messages (
  id         uuid primary key default gen_random_uuid(),
  chat_id    uuid not null references public.chats (id) on delete cascade,
  author_id  uuid not null references public.operators (id),
  body       text not null check (char_length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);

create index chat_messages_chat_idx on public.chat_messages (chat_id, created_at);
create index chat_members_operator_idx on public.chat_members (operator_id);

-- ------------------------------------------------------------
-- CUADERNOS (colecciones de notas compartibles)
-- ------------------------------------------------------------
create table public.notebooks (
  id          uuid primary key default gen_random_uuid(),
  title       text not null,
  description text not null default '',
  owner_id    uuid not null references public.operators (id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.notebook_members (
  notebook_id uuid not null references public.notebooks (id) on delete cascade,
  operator_id uuid not null references public.operators (id) on delete cascade,
  permission  text not null default 'viewer' check (permission in ('viewer', 'editor')),
  joined_at   timestamptz not null default now(),
  primary key (notebook_id, operator_id)
);

-- ------------------------------------------------------------
-- NOTAS (sueltas o dentro de un cuaderno)
-- ------------------------------------------------------------
create table public.notes (
  id          uuid primary key default gen_random_uuid(),
  title       text not null,
  content     text not null default '',
  notebook_id uuid references public.notebooks (id) on delete set null,
  owner_id    uuid not null references public.operators (id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index notes_owner_idx    on public.notes (owner_id);
create index notes_notebook_idx on public.notes (notebook_id);
create index notes_updated_idx  on public.notes (updated_at desc);

-- Compartición explícita de notas (independiente del cuaderno)
create table public.note_shares (
  note_id     uuid not null references public.notes (id) on delete cascade,
  operator_id uuid not null references public.operators (id) on delete cascade,
  permission  text not null default 'viewer'
              check (permission in ('viewer', 'commenter', 'editor')),
  created_at  timestamptz not null default now(),
  primary key (note_id, operator_id)
);

-- Retroalimentación: comentarios sobre notas
create table public.note_comments (
  id         uuid primary key default gen_random_uuid(),
  note_id    uuid not null references public.notes (id) on delete cascade,
  author_id  uuid not null references public.operators (id),
  body       text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);

create index note_comments_note_idx on public.note_comments (note_id, created_at);

-- ------------------------------------------------------------
-- HELPERS DE PERMISOS (security definer para usar en RLS)
-- ------------------------------------------------------------

create or replace function public.is_chat_member(p_chat uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.chat_members m
    where m.chat_id = p_chat and m.operator_id = auth.uid()
  );
$$;

-- Permiso sobre un cuaderno: 'owner' | 'editor' | 'viewer' | null
create or replace function public.notebook_perm(p_notebook uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when n.owner_id = auth.uid() then 'owner'
    else (select nm.permission from public.notebook_members nm
          where nm.notebook_id = p_notebook and nm.operator_id = auth.uid())
  end
  from public.notebooks n
  where n.id = p_notebook;
$$;

create or replace function public.is_notebook_member(p_notebook uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.notebook_perm(p_notebook) is not null;
$$;

-- Permiso sobre una nota: 'owner' | 'editor' | 'commenter' | 'viewer' | null
-- Combina propiedad, share explícito y permiso heredado del cuaderno
-- (gana el más alto).
create or replace function public.note_perm(p_note uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  with base as (
    select n.owner_id, n.notebook_id from public.notes n where n.id = p_note
  ),
  cands as (
    select 'owner'::text as perm from base where owner_id = auth.uid()
    union all
    select ns.permission from public.note_shares ns, base
      where ns.note_id = p_note and ns.operator_id = auth.uid()
    union all
    select case public.notebook_perm(base.notebook_id)
             when 'owner' then 'editor'
             when 'editor' then 'editor'
             when 'viewer' then 'viewer'
           end
      from base where base.notebook_id is not null
  )
  select case
    when bool_or(perm = 'owner')      then 'owner'
    when bool_or(perm = 'editor')     then 'editor'
    when bool_or(perm = 'commenter')  then 'commenter'
    when bool_or(perm = 'viewer')     then 'viewer'
  end
  from cands;
$$;

-- ------------------------------------------------------------
-- RLS
-- ------------------------------------------------------------
alter table public.chats           enable row level security;
alter table public.chat_members    enable row level security;
alter table public.chat_messages   enable row level security;
alter table public.notebooks       enable row level security;
alter table public.notebook_members enable row level security;
alter table public.notes           enable row level security;
alter table public.note_shares     enable row level security;
alter table public.note_comments   enable row level security;

-- CHATS
create policy chats_read on public.chats
  for select to authenticated
  using (public.is_operator() and (created_by = auth.uid() or public.is_chat_member(id)));
create policy chats_insert on public.chats
  for insert to authenticated
  with check (public.is_operator() and created_by = auth.uid());
create policy chats_update on public.chats
  for update to authenticated
  using (created_by = auth.uid()) with check (created_by = auth.uid());
create policy chats_delete on public.chats
  for delete to authenticated
  using (created_by = auth.uid());

create policy chat_members_read on public.chat_members
  for select to authenticated
  using (public.is_operator() and (operator_id = auth.uid() or public.is_chat_member(chat_id)));
create policy chat_members_insert on public.chat_members
  for insert to authenticated
  with check (public.is_operator() and public.is_chat_member(chat_id));
create policy chat_members_delete on public.chat_members
  for delete to authenticated
  using (public.is_operator() and (operator_id = auth.uid() or public.is_chat_member(chat_id)));

create policy chat_messages_read on public.chat_messages
  for select to authenticated
  using (public.is_operator() and public.is_chat_member(chat_id));
create policy chat_messages_insert on public.chat_messages
  for insert to authenticated
  with check (public.is_operator() and author_id = auth.uid() and public.is_chat_member(chat_id));
create policy chat_messages_delete on public.chat_messages
  for delete to authenticated
  using (author_id = auth.uid());

-- NOTEBOOKS
create policy notebooks_read on public.notebooks
  for select to authenticated
  using (public.is_operator() and public.is_notebook_member(id));
create policy notebooks_insert on public.notebooks
  for insert to authenticated
  with check (public.is_operator() and owner_id = auth.uid());
create policy notebooks_update on public.notebooks
  for update to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy notebooks_delete on public.notebooks
  for delete to authenticated
  using (owner_id = auth.uid());

create policy notebook_members_read on public.notebook_members
  for select to authenticated
  using (public.is_operator() and public.is_notebook_member(notebook_id));
create policy notebook_members_insert on public.notebook_members
  for insert to authenticated
  with check (public.is_operator()
              and exists (select 1 from public.notebooks n
                          where n.id = notebook_id and n.owner_id = auth.uid()));
create policy notebook_members_delete on public.notebook_members
  for delete to authenticated
  using (public.is_operator()
         and exists (select 1 from public.notebooks n
                     where n.id = notebook_id and n.owner_id = auth.uid()));

-- NOTES
create policy notes_read on public.notes
  for select to authenticated
  using (public.is_operator() and public.note_perm(id) is not null);
create policy notes_insert on public.notes
  for insert to authenticated
  with check (public.is_operator()
              and owner_id = auth.uid()
              and (notebook_id is null
                   or public.notebook_perm(notebook_id) in ('owner', 'editor')));
create policy notes_update on public.notes
  for update to authenticated
  using (public.is_operator() and public.note_perm(id) in ('owner', 'editor'))
  with check (public.is_operator() and public.note_perm(id) in ('owner', 'editor'));
create policy notes_delete on public.notes
  for delete to authenticated
  using (public.is_operator() and public.note_perm(id) = 'owner');

-- NOTE SHARES
create policy note_shares_read on public.note_shares
  for select to authenticated
  using (public.is_operator()
         and (operator_id = auth.uid()
              or exists (select 1 from public.notes n
                         where n.id = note_id and n.owner_id = auth.uid())));
create policy note_shares_insert on public.note_shares
  for insert to authenticated
  with check (public.is_operator()
              and exists (select 1 from public.notes n
                          where n.id = note_id and n.owner_id = auth.uid()));
create policy note_shares_delete on public.note_shares
  for delete to authenticated
  using (public.is_operator()
         and exists (select 1 from public.notes n
                     where n.id = note_id and n.owner_id = auth.uid()));

-- NOTE COMMENTS
create policy note_comments_read on public.note_comments
  for select to authenticated
  using (public.is_operator() and public.note_perm(note_id) is not null);
create policy note_comments_insert on public.note_comments
  for insert to authenticated
  with check (public.is_operator()
              and author_id = auth.uid()
              and public.note_perm(note_id) in ('owner', 'editor', 'commenter'));
create policy note_comments_delete on public.note_comments
  for delete to authenticated
  using (author_id = auth.uid()
         or exists (select 1 from public.notes n
                    where n.id = note_id and n.owner_id = auth.uid()));
