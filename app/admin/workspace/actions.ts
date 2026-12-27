'use server';

import { createClient } from '@/app/lib/supabase/server';
import { revalidatePath } from 'next/cache';
import type {
  Chat,
  ChatMember,
  ChatMessage,
  Note,
  NoteComment,
  NoteShare,
  Notebook,
  NotebookMember,
  NoteAccess,
  NotebookPermission,
  NotePermission,
  Operator,
} from '../lib';

// ---------------------------------------------------------------
// Workspace colaborativo: chats, cuadernos y notas.
// La privacidad la impone RLS; aquí solo orquestamos.
// ---------------------------------------------------------------

type Result<T = undefined> = ({ ok: true } & (T extends undefined ? object : { data: T })) | { ok: false; error: string };

const ok = <T>(data?: T): Result<T> =>
  (data === undefined ? { ok: true } : { ok: true, data }) as Result<T>;
const fail = (e: unknown): { ok: false; error: string } => ({
  ok: false,
  error: e instanceof Error ? e.message : 'Error inesperado',
});

async function requireOperator() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error('No autenticado');
  const { data: operator } = await supabase
    .from('operators')
    .select('*')
    .eq('id', user.id)
    .single();
  if (!operator?.active) throw new Error('Operador inactivo');
  return { supabase, operator: operator as Operator };
}

const refresh = () => revalidatePath('/admin/workspace');

// ---------- Operadores (para selectores de compartir) ----------

export async function wsListOperators(): Promise<Result<{ id: string; name: string; email: string }[]>> {
  try {
    const { supabase } = await requireOperator();
    const { data, error } = await supabase
      .from('operators')
      .select('id, full_name, email')
      .eq('active', true)
      .order('full_name');
    if (error) throw error;
    return ok(
      (data ?? []).map((o) => ({
        id: o.id,
        name: o.full_name || o.email,
        email: o.email,
      })),
    );
  } catch (e) {
    return fail(e);
  }
}

// ============================================================
// CHATS
// ============================================================

export async function wsListChats(): Promise<Result<Chat[]>> {
  try {
    const { supabase, operator } = await requireOperator();

    const { data: memberships, error: mErr } = await supabase
      .from('chat_members')
      .select('chat_id, last_read_at')
      .eq('operator_id', operator.id);
    if (mErr) throw mErr;
    const chatIds = (memberships ?? []).map((m) => m.chat_id);
    if (!chatIds.length) return ok([]);
    const myRead = new Map((memberships ?? []).map((m) => [m.chat_id, m.last_read_at]));

    const { data: chats, error: cErr } = await supabase
      .from('chats')
      .select('*')
      .in('id', chatIds)
      .order('created_at', { ascending: false });
    if (cErr) throw cErr;

    const { data: allMembers, error: mmErr } = await supabase
      .from('chat_members')
      .select('chat_id, operator_id, operators(full_name, email)')
      .in('chat_id', chatIds);
    if (mmErr) throw mmErr;

    // Últimos mensajes de todos mis chats (una sola consulta, reducimos en JS)
    const { data: recentMsgs } = await supabase
      .from('chat_messages')
      .select('chat_id, body, created_at, author_id, operators(full_name)')
      .in('chat_id', chatIds)
      .order('created_at', { ascending: false })
      .limit(300);

    const membersByChat = new Map<string, ChatMember[]>();
    for (const m of allMembers ?? []) {
      const op = m.operators as unknown as { full_name: string; email: string } | null;
      const list = membersByChat.get(m.chat_id) ?? [];
      list.push({
        chat_id: m.chat_id,
        operator_id: m.operator_id,
        last_read_at: null,
        joined_at: '',
        operator_name: op?.full_name || op?.email || null,
        operator_email: op?.email ?? null,
      });
      membersByChat.set(m.chat_id, list);
    }

    const lastByChat = new Map<string, { body: string; created_at: string; author_name?: string | null }>();
    const unreadByChat = new Map<string, number>();
    for (const msg of recentMsgs ?? []) {
      if (!lastByChat.has(msg.chat_id)) {
        const author = msg.operators as unknown as { full_name: string } | null;
        lastByChat.set(msg.chat_id, {
          body: msg.body,
          created_at: msg.created_at,
          author_name: author?.full_name ?? null,
        });
      }
      const readAt = myRead.get(msg.chat_id);
      if (msg.author_id !== operator.id && (!readAt || msg.created_at > readAt)) {
        unreadByChat.set(msg.chat_id, (unreadByChat.get(msg.chat_id) ?? 0) + 1);
      }
    }

    const result: Chat[] = (chats ?? []).map((c) => ({
      ...c,
      is_group: (membersByChat.get(c.id)?.length ?? 0) > 2,
      members: membersByChat.get(c.id) ?? [],
      last_message: lastByChat.get(c.id) ?? null,
      unread: unreadByChat.get(c.id) ?? 0,
    }));
    return ok(result);
  } catch (e) {
    return fail(e);
  }
}

export async function wsGetChat(chatId: string): Promise<
  Result<{ chat: Chat; messages: ChatMessage[] }>
> {
  try {
    const { supabase } = await requireOperator();
    const [{ data: chat, error: cErr }, { data: members, error: mErr }, { data: msgs, error: gErr }] =
      await Promise.all([
        supabase.from('chats').select('*').eq('id', chatId).single(),
        supabase
          .from('chat_members')
          .select('chat_id, operator_id, last_read_at, joined_at, operators(full_name, email)')
          .eq('chat_id', chatId),
        supabase
          .from('chat_messages')
          .select('id, chat_id, author_id, body, created_at, operators(full_name)')
          .eq('chat_id', chatId)
          .order('created_at', { ascending: true })
          .limit(200),
      ]);
    if (cErr) throw cErr;
    if (mErr) throw mErr;
    if (gErr) throw gErr;

    const chatMembers: ChatMember[] = (members ?? []).map((m) => {
      const op = m.operators as unknown as { full_name: string; email: string } | null;
      return {
        chat_id: m.chat_id,
        operator_id: m.operator_id,
        last_read_at: m.last_read_at,
        joined_at: m.joined_at,
        operator_name: op?.full_name || op?.email || null,
        operator_email: op?.email ?? null,
      };
    });
    const messages: ChatMessage[] = (msgs ?? []).map((m) => ({
      id: m.id,
      chat_id: m.chat_id,
      author_id: m.author_id,
      body: m.body,
      created_at: m.created_at,
      author_name:
        (m.operators as unknown as { full_name: string } | null)?.full_name ?? null,
    }));
    return ok({
      chat: { ...chat, members: chatMembers, is_group: chatMembers.length > 2 },
      messages,
    });
  } catch (e) {
    return fail(e);
  }
}

export async function wsSendMessage(chatId: string, body: string): Promise<Result> {
  try {
    const { supabase, operator } = await requireOperator();
    const text = body.trim();
    if (!text) return { ok: false, error: 'Mensaje vacío' };
    const { error } = await supabase.from('chat_messages').insert({
      chat_id: chatId,
      author_id: operator.id,
      body: text.slice(0, 4000),
    });
    if (error) throw error;
    refresh();
    return ok();
  } catch (e) {
    return fail(e);
  }
}

export async function wsCreateChat(input: {
  name?: string;
  memberIds: string[];
}): Promise<Result<{ id: string }>> {
  try {
    const { supabase, operator } = await requireOperator();
    const others = [...new Set(input.memberIds)].filter((id) => id && id !== operator.id);
    if (!others.length) return { ok: false, error: 'Selecciona al menos un participante' };
    const isGroup = others.length > 1;
    const { data: chat, error } = await supabase
      .from('chats')
      .insert({
        name: isGroup ? input.name?.trim() || null : null,
        created_by: operator.id,
      })
      .select('id')
      .single();
    if (error) throw error;
    const { error: mErr } = await supabase.from('chat_members').insert([
      { chat_id: chat.id, operator_id: operator.id },
      ...others.map((id) => ({ chat_id: chat.id, operator_id: id })),
    ]);
    if (mErr) throw mErr;
    refresh();
    return ok({ id: chat.id });
  } catch (e) {
    return fail(e);
  }
}

export async function wsRenameChat(chatId: string, name: string): Promise<Result> {
  try {
    const { supabase } = await requireOperator();
    const { error } = await supabase
      .from('chats')
      .update({ name: name.trim() || null })
      .eq('id', chatId);
    if (error) throw error;
    refresh();
    return ok();
  } catch (e) {
    return fail(e);
  }
}

export async function wsAddChatMember(chatId: string, operatorId: string): Promise<Result> {
  try {
    const { supabase } = await requireOperator();
    const { error } = await supabase
      .from('chat_members')
      .insert({ chat_id: chatId, operator_id: operatorId });
    if (error) throw error;
    refresh();
    return ok();
  } catch (e) {
    return fail(e);
  }
}

export async function wsRemoveChatMember(chatId: string, operatorId: string): Promise<Result> {
  try {
    const { supabase } = await requireOperator();
    const { error } = await supabase
      .from('chat_members')
      .delete()
      .eq('chat_id', chatId)
      .eq('operator_id', operatorId);
    if (error) throw error;
    refresh();
    return ok();
  } catch (e) {
    return fail(e);
  }
}

export async function wsMarkChatRead(chatId: string): Promise<Result> {
  try {
    const { supabase, operator } = await requireOperator();
    await supabase
      .from('chat_members')
      .update({ last_read_at: new Date().toISOString() })
      .eq('chat_id', chatId)
      .eq('operator_id', operator.id);
    return ok();
  } catch (e) {
    return fail(e);
  }
}

export async function wsDeleteChat(chatId: string): Promise<Result> {
  try {
    const { supabase } = await requireOperator();
    const { error } = await supabase.from('chats').delete().eq('id', chatId);
    if (error) throw error;
    refresh();
    return ok();
  } catch (e) {
    return fail(e);
  }
}

// ============================================================
// CUADERNOS
// ============================================================

export async function wsListNotebooks(): Promise<Result<Notebook[]>> {
  try {
    const { supabase, operator } = await requireOperator();
    const { data: notebooks, error } = await supabase
      .from('notebooks')
      .select('*')
      .order('updated_at', { ascending: false });
    if (error) throw error;
    if (!notebooks?.length) return ok([]);

    const ids = notebooks.map((n) => n.id);
    const [{ data: members }, { data: notes }] = await Promise.all([
      supabase
        .from('notebook_members')
        .select('notebook_id, operator_id, permission, operators(full_name, email)')
        .in('notebook_id', ids),
      supabase.from('notes').select('notebook_id').in('notebook_id', ids),
    ]);

    const membersByNb = new Map<string, NotebookMember[]>();
    for (const m of members ?? []) {
      const op = m.operators as unknown as { full_name: string; email: string } | null;
      const list = membersByNb.get(m.notebook_id) ?? [];
      list.push({
        notebook_id: m.notebook_id,
        operator_id: m.operator_id,
        permission: m.permission as NotebookPermission,
        operator_name: op?.full_name || op?.email || null,
        operator_email: op?.email ?? null,
      });
      membersByNb.set(m.notebook_id, list);
    }
    const counts = new Map<string, number>();
    for (const n of notes ?? []) {
      if (n.notebook_id) counts.set(n.notebook_id, (counts.get(n.notebook_id) ?? 0) + 1);
    }

    return ok(
      notebooks.map((n) => ({
        ...n,
        my_permission: (n.owner_id === operator.id
          ? 'owner'
          : membersByNb.get(n.id)?.find((m) => m.operator_id === operator.id)?.permission) as
          | 'owner'
          | NotebookPermission
          | undefined,
        members: membersByNb.get(n.id) ?? [],
        note_count: counts.get(n.id) ?? 0,
      })),
    );
  } catch (e) {
    return fail(e);
  }
}

export async function wsCreateNotebook(input: {
  title: string;
  description?: string;
  members?: { operator_id: string; permission: NotebookPermission }[];
}): Promise<Result<{ id: string }>> {
  try {
    const { supabase, operator } = await requireOperator();
    const title = input.title.trim();
    if (!title) return { ok: false, error: 'El cuaderno necesita un título' };
    const { data: nb, error } = await supabase
      .from('notebooks')
      .insert({ title, description: input.description?.trim() ?? '', owner_id: operator.id })
      .select('id')
      .single();
    if (error) throw error;
    const memberRows = (input.members ?? [])
      .filter((m) => m.operator_id && m.operator_id !== operator.id)
      .map((m) => ({
        notebook_id: nb.id,
        operator_id: m.operator_id,
        permission: m.permission === 'editor' ? 'editor' : 'viewer',
      }));
    if (memberRows.length) {
      const { error: mErr } = await supabase.from('notebook_members').insert(memberRows);
      if (mErr) throw mErr;
    }
    refresh();
    return ok({ id: nb.id });
  } catch (e) {
    return fail(e);
  }
}

export async function wsUpdateNotebook(
  id: string,
  input: { title: string; description?: string },
): Promise<Result> {
  try {
    const { supabase } = await requireOperator();
    const title = input.title.trim();
    if (!title) return { ok: false, error: 'El cuaderno necesita un título' };
    const { error } = await supabase
      .from('notebooks')
      .update({ title, description: input.description?.trim() ?? '', updated_at: new Date().toISOString() })
      .eq('id', id);
    if (error) throw error;
    refresh();
    return ok();
  } catch (e) {
    return fail(e);
  }
}

export async function wsSetNotebookMembers(
  notebookId: string,
  members: { operator_id: string; permission: NotebookPermission }[],
): Promise<Result> {
  try {
    const { supabase, operator } = await requireOperator();
    const { error: dErr } = await supabase
      .from('notebook_members')
      .delete()
      .eq('notebook_id', notebookId);
    if (dErr) throw dErr;
    const rows = members
      .filter((m) => m.operator_id && m.operator_id !== operator.id)
      .map((m) => ({
        notebook_id: notebookId,
        operator_id: m.operator_id,
        permission: m.permission === 'editor' ? 'editor' : 'viewer',
      }));
    if (rows.length) {
      const { error: iErr } = await supabase.from('notebook_members').insert(rows);
      if (iErr) throw iErr;
    }
    refresh();
    return ok();
  } catch (e) {
    return fail(e);
  }
}

export async function wsDeleteNotebook(id: string): Promise<Result> {
  try {
    const { supabase } = await requireOperator();
    const { error } = await supabase.from('notebooks').delete().eq('id', id);
    if (error) throw error;
    refresh();
    return ok();
  } catch (e) {
    return fail(e);
  }
}

// ============================================================
// NOTAS
// ============================================================

export async function wsListNotes(notebookId?: string | null): Promise<Result<Note[]>> {
  try {
    const { supabase } = await requireOperator();
    let q = supabase
      .from('notes')
      .select('id, title, content, notebook_id, owner_id, created_at, updated_at, operators!notes_owner_id_fkey(full_name)')
      .order('updated_at', { ascending: false })
      .limit(200);
    if (notebookId) q = q.eq('notebook_id', notebookId);
    else q = q.is('notebook_id', null);
    const { data: notes, error } = await q;
    if (error) throw error;
    if (!notes?.length) return ok([]);

    // Permiso efectivo por nota (RPC security definer) + conteo de comentarios
    const ids = notes.map((n) => n.id);
    const [{ data: shares }, { data: comments }] = await Promise.all([
      supabase.from('note_shares').select('note_id').in('note_id', ids),
      supabase.from('note_comments').select('note_id').in('note_id', ids),
    ]);
    const shareCount = new Map<string, number>();
    for (const s of shares ?? []) shareCount.set(s.note_id, (shareCount.get(s.note_id) ?? 0) + 1);
    const commentCount = new Map<string, number>();
    for (const c of comments ?? []) commentCount.set(c.note_id, (commentCount.get(c.note_id) ?? 0) + 1);

    const result: Note[] = [];
    for (const n of notes) {
      const { data: perm } = await supabase.rpc('note_perm', { p_note: n.id });
      const op = n.operators as unknown as { full_name: string } | null;
      result.push({
        id: n.id,
        title: n.title,
        content: n.content,
        notebook_id: n.notebook_id,
        owner_id: n.owner_id,
        created_at: n.created_at,
        updated_at: n.updated_at,
        owner_name: op?.full_name ?? null,
        my_access: (perm as NoteAccess | null) ?? undefined,
        comment_count: commentCount.get(n.id) ?? 0,
      });
    }
    // orden secundario: las que puedo editar primero no — mantenemos updated_at
    return ok(result);
  } catch (e) {
    return fail(e);
  }
}

export async function wsGetNote(noteId: string): Promise<
  Result<{ note: Note; shares: NoteShare[]; comments: NoteComment[] }>
> {
  try {
    const { supabase } = await requireOperator();
    const [{ data: note, error: nErr }, { data: shares, error: sErr }, { data: comments, error: cErr }] =
      await Promise.all([
        supabase
          .from('notes')
          .select('id, title, content, notebook_id, owner_id, created_at, updated_at, operators!notes_owner_id_fkey(full_name)')
          .eq('id', noteId)
          .single(),
        supabase
          .from('note_shares')
          .select('note_id, operator_id, permission, operators(full_name, email)')
          .eq('note_id', noteId),
        supabase
          .from('note_comments')
          .select('id, note_id, author_id, body, created_at, operators(full_name)')
          .eq('note_id', noteId)
          .order('created_at', { ascending: true }),
      ]);
    if (nErr) throw nErr;
    if (sErr) throw sErr;
    if (cErr) throw cErr;

    const { data: perm } = await supabase.rpc('note_perm', { p_note: noteId });
    const op = note.operators as unknown as { full_name: string } | null;
    const shareList: NoteShare[] = (shares ?? []).map((s) => {
      const sop = s.operators as unknown as { full_name: string; email: string } | null;
      return {
        note_id: s.note_id,
        operator_id: s.operator_id,
        permission: s.permission as NotePermission,
        operator_name: sop?.full_name || sop?.email || null,
        operator_email: sop?.email ?? null,
      };
    });
    const commentList: NoteComment[] = (comments ?? []).map((c) => ({
      id: c.id,
      note_id: c.note_id,
      author_id: c.author_id,
      body: c.body,
      created_at: c.created_at,
      author_name: (c.operators as unknown as { full_name: string } | null)?.full_name ?? null,
    }));
    return ok({
      note: {
        id: note.id,
        title: note.title,
        content: note.content,
        notebook_id: note.notebook_id,
        owner_id: note.owner_id,
        created_at: note.created_at,
        updated_at: note.updated_at,
        owner_name: op?.full_name ?? null,
        my_access: (perm as NoteAccess | null) ?? undefined,
      },
      shares: shareList,
      comments: commentList,
    });
  } catch (e) {
    return fail(e);
  }
}

export async function wsCreateNote(input: {
  title: string;
  content?: string;
  notebookId?: string | null;
}): Promise<Result<{ id: string }>> {
  try {
    const { supabase, operator } = await requireOperator();
    const title = input.title.trim();
    if (!title) return { ok: false, error: 'La nota necesita un título' };
    const { data: note, error } = await supabase
      .from('notes')
      .insert({
        title,
        content: input.content ?? '',
        notebook_id: input.notebookId ?? null,
        owner_id: operator.id,
      })
      .select('id')
      .single();
    if (error) throw error;
    refresh();
    return ok({ id: note.id });
  } catch (e) {
    return fail(e);
  }
}

export async function wsUpdateNote(
  id: string,
  input: { title: string; content: string },
): Promise<Result> {
  try {
    const { supabase } = await requireOperator();
    const title = input.title.trim();
    if (!title) return { ok: false, error: 'La nota necesita un título' };
    const { error } = await supabase
      .from('notes')
      .update({ title, content: input.content, updated_at: new Date().toISOString() })
      .eq('id', id);
    if (error) throw error;
    refresh();
    return ok();
  } catch (e) {
    return fail(e);
  }
}

export async function wsMoveNote(noteId: string, notebookId: string | null): Promise<Result> {
  try {
    const { supabase } = await requireOperator();
    // RLS no valida el cuaderno destino en UPDATE: lo comprobamos aquí
    // para que nadie "inyecte" su nota en un cuaderno ajeno.
    if (notebookId) {
      const { data: perm } = await supabase.rpc('notebook_perm', { p_notebook: notebookId });
      if (perm !== 'owner' && perm !== 'editor') {
        return { ok: false, error: 'No tienes permiso de edición en ese cuaderno' };
      }
    }
    const { error } = await supabase
      .from('notes')
      .update({ notebook_id: notebookId, updated_at: new Date().toISOString() })
      .eq('id', noteId);
    if (error) throw error;
    refresh();
    return ok();
  } catch (e) {
    return fail(e);
  }
}

export async function wsDeleteNote(id: string): Promise<Result> {
  try {
    const { supabase } = await requireOperator();
    const { error } = await supabase.from('notes').delete().eq('id', id);
    if (error) throw error;
    refresh();
    return ok();
  } catch (e) {
    return fail(e);
  }
}

export async function wsSetNoteShares(
  noteId: string,
  shares: { operator_id: string; permission: NotePermission }[],
): Promise<Result> {
  try {
    const { supabase, operator } = await requireOperator();
    const { error: dErr } = await supabase.from('note_shares').delete().eq('note_id', noteId);
    if (dErr) throw dErr;
    const rows = shares
      .filter((s) => s.operator_id && s.operator_id !== operator.id)
      .map((s) => ({
        note_id: noteId,
        operator_id: s.operator_id,
        permission: s.permission,
      }));
    if (rows.length) {
      const { error: iErr } = await supabase.from('note_shares').insert(rows);
      if (iErr) throw iErr;
    }
    refresh();
    return ok();
  } catch (e) {
    return fail(e);
  }
}

export async function wsAddNoteComment(noteId: string, body: string): Promise<Result> {
  try {
    const { supabase, operator } = await requireOperator();
    const text = body.trim();
    if (!text) return { ok: false, error: 'Comentario vacío' };
    const { error } = await supabase.from('note_comments').insert({
      note_id: noteId,
      author_id: operator.id,
      body: text.slice(0, 2000),
    });
    if (error) throw error;
    refresh();
    return ok();
  } catch (e) {
    return fail(e);
  }
}

export async function wsDeleteNoteComment(id: string): Promise<Result> {
  try {
    const { supabase } = await requireOperator();
    const { error } = await supabase.from('note_comments').delete().eq('id', id);
    if (error) throw error;
    refresh();
    return ok();
  } catch (e) {
    return fail(e);
  }
}
