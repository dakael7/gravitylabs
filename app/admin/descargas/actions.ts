'use server';

import { revalidatePath } from 'next/cache';
import { requireOperator } from '../actions';
import { logDebug } from '../lib/debugLog';

// ============================================================
// CATÁLOGO DE DESCARGAS — server actions (panel admin)
// Todas exigen sesión de operador; el RLS refuerza en DB.
// ============================================================

const PLATFORMS = ['windows', 'android', 'macos', 'linux', 'ios', 'web'] as const;
export type DownloadPlatform = (typeof PLATFORMS)[number];

function revalidateCatalog() {
  revalidatePath('/admin/descargas');
  revalidatePath('/');
}

function assertPlatform(p: string): asserts p is DownloadPlatform {
  if (!PLATFORMS.includes(p as DownloadPlatform)) throw new Error(`Plataforma inválida: ${p}`);
}

function logCatalog(action: string, meta?: Record<string, unknown>) {
  return logDebug('descargas', 'info', `Catálogo: ${action}`, meta);
}

// ---------- Suites ----------

export interface SuiteInput {
  id?: string;
  name: string;
  tagline?: string;
  sort_order?: number;
}

export async function upsertSuite(input: SuiteInput) {
  const { supabase } = await requireOperator();
  const row = {
    name: input.name.trim(),
    tagline: input.tagline?.trim() ?? '',
    sort_order: input.sort_order ?? 0,
    updated_at: new Date().toISOString(),
  };
  if (input.id) {
    const { error } = await supabase
      .from('download_suites')
      .update(row)
      .eq('id', input.id);
    if (error) throw new Error(error.message);
    await logCatalog(`suite actualizada: ${input.name}`);
    revalidateCatalog();
    return;
  }
  const { data, error } = await supabase
    .from('download_suites')
    .insert(row)
    .select('id')
    .single();
  if (error) throw new Error(error.message);
  await logCatalog(`suite creada: ${input.name}`);
  revalidateCatalog();
  return data?.id as string | undefined;
}

// ---------- Apps ----------

export interface AppInput {
  id?: string;
  suite_id: string;
  name: string;
  slug: string;
  tagline?: string;
  category?: string;
  icon_url?: string | null;
  logo_url?: string | null;
  status?: 'available' | 'beta' | 'coming' | 'lts';
  visibility?: 'draft' | 'published' | 'archived';
  sort_order?: number;
}

export async function upsertApp(input: AppInput) {
  const { supabase } = await requireOperator();
  const row = {
    suite_id: input.suite_id,
    name: input.name.trim(),
    slug: input.slug.trim().toLowerCase(),
    tagline: input.tagline?.trim() ?? '',
    category: input.category?.trim() ?? '',
    icon_url: input.icon_url || null,
    logo_url: input.logo_url || null,
    status: input.status ?? 'available',
    visibility: input.visibility ?? 'draft',
    sort_order: input.sort_order ?? 0,
    updated_at: new Date().toISOString(),
  };
  const q = input.id
    ? supabase.from('download_apps').update(row).eq('id', input.id)
    : supabase.from('download_apps').insert(row);
  const { error } = await q;
  if (error) throw new Error(error.message);
  await logCatalog(`${input.id ? 'app actualizada' : 'app creada'}: ${input.name}`, {
    slug: input.slug,
    visibility: input.visibility,
  });
  revalidateCatalog();
}

export async function setAppVisibility(
  appId: string,
  visibility: 'draft' | 'published' | 'archived',
) {
  const { supabase } = await requireOperator();
  const { error } = await supabase
    .from('download_apps')
    .update({ visibility, updated_at: new Date().toISOString() })
    .eq('id', appId);
  if (error) throw new Error(error.message);
  await logCatalog(`visibilidad app → ${visibility}`, { appId });
  revalidateCatalog();
}

// ---------- Releases (builds / versiones por plataforma) ----------

export interface ReleaseInput {
  id?: string;
  app_id: string;
  platform: string;
  label?: string;
  format?: string;
  version?: string;
  channel?: string;
  file_url?: string | null;
  external?: boolean;
  button_label?: string;
  size_label?: string | null;
  size_bytes?: number | null;
  checksum?: string | null;
  notes?: string | null;
  requirements?: string | null;
  network?: string | null;
  hardware?: string | null;
  signed?: boolean;
  is_active?: boolean;
  is_default?: boolean;
  sort_order?: number;
}

export async function upsertRelease(input: ReleaseInput) {
  const { supabase } = await requireOperator();
  assertPlatform(input.platform);
  const row = {
    app_id: input.app_id,
    platform: input.platform,
    label: input.label?.trim() ?? '',
    format: input.format?.trim() ?? '',
    version: input.version?.trim() ?? '',
    channel: input.channel?.trim() || 'Descarga directa',
    file_url: input.file_url?.trim() || null,
    external: input.external ?? false,
    button_label: input.button_label?.trim() || 'Descargar',
    size_label: input.size_label ?? null,
    size_bytes: input.size_bytes ?? null,
    checksum: input.checksum ?? null,
    notes: input.notes ?? null,
    requirements: input.requirements ?? null,
    network: input.network ?? null,
    hardware: input.hardware ?? null,
    signed: input.signed ?? false,
    is_active: input.is_active ?? true,
    is_default: input.is_default ?? false,
    sort_order: input.sort_order ?? 0,
    published_at: input.is_active === false ? null : new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  // Si se marca como default, quitar el flag de los hermanos (app+platform)
  if (row.is_default) {
    await supabase
      .from('download_releases')
      .update({ is_default: false, updated_at: row.updated_at })
      .eq('app_id', row.app_id)
      .eq('platform', row.platform)
      .neq('id', input.id ?? '00000000-0000-0000-0000-000000000000');
  }

  const q = input.id
    ? supabase.from('download_releases').update(row).eq('id', input.id)
    : supabase.from('download_releases').insert(row);
  const { error } = await q;
  if (error) throw new Error(error.message);
  await logCatalog(`release guardado: ${input.platform} v${input.version ?? ''}`, {
    app_id: input.app_id,
    file_url: input.file_url ?? null,
  });
  revalidateCatalog();
}

export async function setReleaseActive(id: string, isActive: boolean) {
  const { supabase } = await requireOperator();
  const { error } = await supabase
    .from('download_releases')
    .update({
      is_active: isActive,
      published_at: isActive ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id);
  if (error) throw new Error(error.message);
  await logCatalog(`release ${isActive ? 'activado' : 'desactivado'}`, { id });
  revalidateCatalog();
}

export async function deleteRelease(id: string) {
  const { supabase } = await requireOperator();
  const { error } = await supabase.from('download_releases').delete().eq('id', id);
  if (error) throw new Error(error.message);
  await logCatalog('release eliminado', { id });
  revalidateCatalog();
}

export async function setDefaultRelease(appId: string, platform: string, releaseId: string) {
  const { supabase } = await requireOperator();
  assertPlatform(platform);
  const now = new Date().toISOString();
  await supabase
    .from('download_releases')
    .update({ is_default: false, updated_at: now })
    .eq('app_id', appId)
    .eq('platform', platform);
  const { error } = await supabase
    .from('download_releases')
    .update({ is_default: true, updated_at: now })
    .eq('id', releaseId);
  if (error) throw new Error(error.message);
  await logCatalog('release marcado por defecto', { appId, platform, releaseId });
  revalidateCatalog();
}

// NOTA: la subida de archivos (instaladores/íconos) se hace en el
// navegador directo a Supabase Storage — ver uploadClient.ts.
// Las Server Actions tienen un límite de ~1 MB que no sirve para APK/EXE.
