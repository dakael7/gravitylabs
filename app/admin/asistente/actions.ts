'use server';

import { createClient } from '@/app/lib/supabase/server';
import { revalidatePath } from 'next/cache';
import { ROLE_LABELS, type OperatorRole } from '../lib';

// Conversaciones con Entrophy — privadas por operador (RLS).

type Result<T = undefined> = ({ ok: true } & (T extends undefined ? object : { data: T })) | { ok: false; error: string };
const ok = <T>(data?: T): Result<T> =>
  (data === undefined ? { ok: true } : { ok: true, data }) as Result<T>;
const fail = (e: unknown): { ok: false; error: string } => ({
  ok: false,
  error: e instanceof Error ? e.message : 'Error inesperado',
});

export interface EntrophyChatItem {
  id: string;
  title: string;
  updated_at: string;
  preview?: string | null;
}

// Preview legible para la sidebar: quita sintaxis Markdown cruda
// (bloques de código, negritas, enlaces, encabezados, viñetas) y
// colapsa saltos de línea antes de truncar.
function previewText(raw: string): string | null {
  const clean = raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)(.*?)\1/g, '$2')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/\|/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return clean || null;
}

export async function entrophyListChats(): Promise<Result<EntrophyChatItem[]>> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return { ok: false, error: 'No autenticado' };

    const { data: chats, error } = await supabase
      .from('entrophy_chats')
      .select('id, title, updated_at')
      .order('updated_at', { ascending: false })
      .limit(50);
    if (error) throw error;
    if (!chats?.length) return ok([]);

    // Último mensaje de cada chat para el preview
    const ids = chats.map((c) => c.id);
    const { data: msgs } = await supabase
      .from('entrophy_messages')
      .select('chat_id, text, created_at')
      .in('chat_id', ids)
      .order('created_at', { ascending: false })
      .limit(200);
    const lastByChat = new Map<string, string>();
    for (const m of msgs ?? []) {
      if (!lastByChat.has(m.chat_id)) lastByChat.set(m.chat_id, m.text);
    }

    return ok(
      chats.map((c) => ({
        id: c.id,
        title: c.title,
        updated_at: c.updated_at,
        preview: lastByChat.has(c.id) ? previewText(lastByChat.get(c.id)!) : null,
      })),
    );
  } catch (e) {
    return fail(e);
  }
}

export async function entrophyGetChat(
  chatId: string,
): Promise<Result<{ id: string; title: string; messages: { role: 'user' | 'assistant'; text: string }[] }>> {
  try {
    const supabase = await createClient();
    const [{ data: chat, error: cErr }, { data: msgs, error: mErr }] = await Promise.all([
      supabase.from('entrophy_chats').select('id, title').eq('id', chatId).single(),
      supabase
        .from('entrophy_messages')
        .select('role, text')
        .eq('chat_id', chatId)
        .order('created_at', { ascending: true })
        .limit(200),
    ]);
    if (cErr) throw cErr;
    if (mErr) throw mErr;
    return ok({
      id: chat.id,
      title: chat.title,
      messages: (msgs ?? []).map((m) => ({ role: m.role as 'user' | 'assistant', text: m.text })),
    });
  } catch (e) {
    return fail(e);
  }
}

export async function entrophyRenameChat(chatId: string, title: string): Promise<Result> {
  try {
    const supabase = await createClient();
    const t = title.trim().slice(0, 80);
    if (!t) return { ok: false, error: 'Título vacío' };
    const { error } = await supabase
      .from('entrophy_chats')
      .update({ title: t, updated_at: new Date().toISOString() })
      .eq('id', chatId);
    if (error) throw error;
    revalidatePath('/admin/asistente');
    return ok();
  } catch (e) {
    return fail(e);
  }
}

export async function entrophyDeleteChat(chatId: string): Promise<Result> {
  try {
    const supabase = await createClient();
    const { error } = await supabase.from('entrophy_chats').delete().eq('id', chatId);
    if (error) throw error;
    revalidatePath('/admin/asistente');
    return ok();
  } catch (e) {
    return fail(e);
  }
}

// ---------- Preferencias de personalización de Entrophy ----------

export interface EntrophyPrefs {
  assistant_name: string;
  tone: 'profesional' | 'cercano' | 'formal' | 'casual';
  verbosity: 'concisa' | 'equilibrada' | 'detallada';
  custom_instructions: string;
  feedback_mode: boolean;
  /** 'auto' | 'ensemble' (2 modelos) | 'orchestra' (4 modelos) | id de modelo */
  model_choice: string;
  /** Estrategia del orquestador: compare | synthesize | refine | sections | split */
  orchestra_strategy: string;
}

const PREFS_DEFAULT: EntrophyPrefs = {
  assistant_name: 'Entrophy',
  tone: 'profesional',
  verbosity: 'equilibrada',
  custom_instructions: '',
  feedback_mode: false,
  model_choice: 'auto',
  orchestra_strategy: 'compare',
};

const ORCHESTRA_STRATEGIES = ['compare', 'synthesize', 'refine', 'sections', 'split'] as const;

// Nombre y rol del operador para personalizar la bienvenida del chat.
export async function entrophyGetMe(): Promise<Result<{ name: string; roleLabel: string }>> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return { ok: false, error: 'No autenticado' };
    const { data: op } = await supabase
      .from('operators')
      .select('full_name, email, role')
      .eq('id', user.id)
      .maybeSingle();
    const full = op?.full_name?.trim() ?? '';
    // Primer nombre para el saludo; fallback al prefijo del email.
    const name = full ? full.split(/\s+/)[0] : (op?.email?.split('@')[0] ?? '');
    const role = (op?.role ?? '') as OperatorRole;
    return ok({ name, roleLabel: ROLE_LABELS[role] ?? op?.role ?? '' });
  } catch (e) {
    return fail(e);
  }
}

export async function entrophyGetPrefs(): Promise<Result<EntrophyPrefs>> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return { ok: false, error: 'No autenticado' };
    const { data } = await supabase
      .from('entrophy_prefs')
      .select('assistant_name, tone, verbosity, custom_instructions, feedback_mode, model_choice, orchestra_strategy')
      .eq('operator_id', user.id)
      .maybeSingle();
    return ok(data ? { ...PREFS_DEFAULT, ...data } : PREFS_DEFAULT);
  } catch (e) {
    return fail(e);
  }
}

export async function entrophySavePrefs(prefs: Partial<EntrophyPrefs>): Promise<Result<EntrophyPrefs>> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return { ok: false, error: 'No autenticado' };

    const clean: EntrophyPrefs = {
      assistant_name: String(prefs.assistant_name ?? PREFS_DEFAULT.assistant_name).trim().slice(0, 40) || 'Entrophy',
      tone: ['profesional', 'cercano', 'formal', 'casual'].includes(String(prefs.tone))
        ? (prefs.tone as EntrophyPrefs['tone'])
        : PREFS_DEFAULT.tone,
      verbosity: ['concisa', 'equilibrada', 'detallada'].includes(String(prefs.verbosity))
        ? (prefs.verbosity as EntrophyPrefs['verbosity'])
        : PREFS_DEFAULT.verbosity,
      custom_instructions: String(prefs.custom_instructions ?? '').slice(0, 2000),
      feedback_mode: prefs.feedback_mode === true,
      model_choice: typeof prefs.model_choice === 'string' && prefs.model_choice.trim()
        ? prefs.model_choice.trim().slice(0, 60)
        : PREFS_DEFAULT.model_choice,
      orchestra_strategy: ORCHESTRA_STRATEGIES.includes(
        String(prefs.orchestra_strategy) as (typeof ORCHESTRA_STRATEGIES)[number],
      )
        ? String(prefs.orchestra_strategy)
        : PREFS_DEFAULT.orchestra_strategy,
    };

    const { data, error } = await supabase
      .from('entrophy_prefs')
      .upsert({ operator_id: user.id, ...clean, updated_at: new Date().toISOString() })
      .select('assistant_name, tone, verbosity, custom_instructions, feedback_mode, model_choice, orchestra_strategy')
      .single();
    if (error) throw error;
    revalidatePath('/admin/asistente');
    return ok({ ...PREFS_DEFAULT, ...data });
  } catch (e) {
    return fail(e);
  }
}

// Cambio rápido de modelo/orquestación sin tocar el resto de prefs.
// choice: 'auto' | 'ensemble' | id de modelo del registry.
export async function entrophySetModelChoice(choice: string): Promise<Result<{ model_choice: string }>> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return { ok: false, error: 'No autenticado' };

    const clean = choice.trim().slice(0, 60) || 'auto';
    const { error } = await supabase
      .from('entrophy_prefs')
      .upsert({
        operator_id: user.id,
        model_choice: clean,
        updated_at: new Date().toISOString(),
      });
    if (error) throw error;
    return ok({ model_choice: clean });
  } catch (e) {
    return fail(e);
  }
}

// Estrategia del orquestador multi-modelo.
export async function entrophySetStrategy(
  strategy: string,
): Promise<Result<{ orchestra_strategy: string }>> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return { ok: false, error: 'No autenticado' };

    const clean = ORCHESTRA_STRATEGIES.includes(
      strategy as (typeof ORCHESTRA_STRATEGIES)[number],
    )
      ? strategy
      : 'compare';
    const { error } = await supabase
      .from('entrophy_prefs')
      .upsert({
        operator_id: user.id,
        orchestra_strategy: clean,
        updated_at: new Date().toISOString(),
      });
    if (error) throw error;
    return ok({ orchestra_strategy: clean });
  } catch (e) {
    return fail(e);
  }
}
