import type { SupabaseClient } from '@supabase/supabase-js';
import type { License, Client, Product, Operator } from '../../lib';

// Contexto compartido: carga los datasets base una sola vez por
// reporte y aplica el rango de fechas cuando aplica.

export interface ReportCtx {
  supabase: SupabaseClient;
  from: Date | null;
  to: Date | null;
  now: Date;
}

export interface QuoteRow {
  id: string;
  quote_number: string;
  client_id: string | null;
  prospect_name: string | null;
  prospect_rif: string | null;
  status: string;
  currency: string;
  subtotal: number;
  tax_amount: number;
  total: number;
  issued_at: string;
  valid_until: string;
  sent_at: string | null;
  closed_at: string | null;
  close_reason: string | null;
  created_at: string;
  created_by: string | null;
}

export interface QuoteItemRow {
  quote_id: string;
  product_id: string | null;
  description: string;
  quantity: number;
  unit_price: number;
}

export interface DeviceRow {
  id: string;
  license_id: string;
  product_id: string;
  device_id: string;
  device_name: string | null;
  status: string;
  activated_at: string;
  last_seen_at: string | null;
  license_key?: string;
  client_name?: string;
  client_rif?: string;
  product_name?: string;
  connection?: string;
}

export interface LicenseEventRow {
  id: string;
  license_id: string | null;
  client_id: string | null;
  operator_id: string | null;
  action: string;
  payload: Record<string, unknown>;
  totp_verified: boolean;
  created_at: string;
}

export interface ApiKeyRow {
  id: string;
  name: string;
  key_prefix: string;
  scopes: string[];
  active: boolean;
  last_used_at: string | null;
  created_at: string;
}

export interface EntrophyChatRow {
  id: string;
  operator_id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface EntrophyMessageRow {
  id: string;
  chat_id: string;
  role: string;
  text: string;
  created_at: string;
}

export interface AiMemoryRow {
  id: string;
  operator_id: string;
  key: string;
  value: string;
  created_at: string;
  updated_at: string;
}

export interface DownloadAppRow {
  id: string;
  suite_id: string;
  name: string;
  slug: string;
  tagline: string;
  category: string;
  status: string;
  visibility: string;
  created_at: string;
}

export interface DownloadReleaseRow {
  id: string;
  app_id: string;
  platform: string;
  version: string;
  channel: string;
  file_url: string | null;
  external: boolean;
  is_active: boolean;
  is_default: boolean;
  size_bytes: number | null;
  published_at: string | null;
  created_at: string;
}

export interface DebugLogRow {
  id: string;
  level: string;
  source: string;
  operator_id: string | null;
  message: string;
  meta: Record<string, unknown> | null;
  created_at: string;
}

export interface NotificationRow {
  id: string;
  level: string;
  title: string;
  link: string | null;
  dedupe_key: string | null;
  read_at: string | null;
  created_at: string;
}

export interface NotebookRow {
  id: string;
  title: string;
  owner_id: string;
  created_at: string;
  updated_at: string;
}

export interface NoteRow {
  id: string;
  title: string;
  notebook_id: string | null;
  owner_id: string;
  created_at: string;
  updated_at: string;
}

export interface DownloadEventRow {
  id: string;
  app_slug: string;
  release_key: string | null;
  platform: string | null;
  created_at: string;
}

export interface CoreData {
  licenses: License[];
  clients: Client[];
  products: Product[];
  operators: Operator[];
  quotes: QuoteRow[];
  quoteItems: QuoteItemRow[];
  devices: DeviceRow[];
  licenseEvents: LicenseEventRow[];
  apiKeys: ApiKeyRow[];
  entrophyChats: EntrophyChatRow[];
  entrophyMessages: EntrophyMessageRow[];
  aiMemories: AiMemoryRow[];
  downloadApps: DownloadAppRow[];
  downloadReleases: DownloadReleaseRow[];
  debugLogs: DebugLogRow[];
  notifications: NotificationRow[];
  notebooks: NotebookRow[];
  notes: NoteRow[];
  downloadEvents: DownloadEventRow[];
}

export async function loadCore(supabase: SupabaseClient): Promise<CoreData> {
  const [
    licRes,
    cliRes,
    prodRes,
    opRes,
    quoRes,
    devRes,
    evtRes,
    keyRes,
    chatsRes,
    msgsRes,
    memRes,
    dAppRes,
    dRelRes,
    dbgRes,
    ntfRes,
    nbRes,
    noteRes,
    dlEvRes,
  ] = await Promise.all([
    supabase.from('v_licenses').select('*').order('created_at', { ascending: false }).limit(10000),
    supabase.from('clients').select('*').limit(5000),
    supabase.from('products').select('*'),
    supabase.from('operators').select('*'),
    supabase.from('quotes').select('*').order('created_at', { ascending: false }).limit(5000),
    supabase.from('v_devices').select('*').limit(10000),
    supabase.from('license_events').select('*').order('created_at', { ascending: false }).limit(10000),
    supabase.from('api_keys').select('id, name, key_prefix, scopes, active, last_used_at, created_at').limit(1000),
    supabase.from('entrophy_chats').select('*').order('updated_at', { ascending: false }).limit(5000),
    supabase.from('entrophy_messages').select('*').order('created_at', { ascending: false }).limit(20000),
    supabase.from('ai_memories').select('*').limit(5000),
    supabase.from('download_apps').select('*').limit(1000),
    supabase.from('download_releases').select('*').limit(5000),
    supabase.from('debug_logs').select('*').order('created_at', { ascending: false }).limit(5000),
    supabase.from('admin_notifications').select('id, level, title, link, dedupe_key, read_at, created_at').order('created_at', { ascending: false }).limit(2000),
    supabase.from('notebooks').select('*').limit(2000),
    supabase.from('notes').select('*').limit(5000),
    supabase.from('download_events').select('*').order('created_at', { ascending: false }).limit(50000),
  ]);

  const quotes = (quoRes.data ?? []) as QuoteRow[];
  const quoteIds = quotes.map((q) => q.id);
  let quoteItems: QuoteItemRow[] = [];
  if (quoteIds.length) {
    const { data } = await supabase
      .from('quote_items')
      .select('quote_id, product_id, description, quantity, unit_price')
      .in('quote_id', quoteIds)
      .limit(20000);
    quoteItems = (data ?? []) as QuoteItemRow[];
  }

  return {
    licenses: (licRes.data ?? []) as unknown as License[],
    clients: (cliRes.data ?? []) as Client[],
    products: (prodRes.data ?? []) as Product[],
    operators: (opRes.data ?? []) as Operator[],
    quotes,
    quoteItems,
    devices: (devRes.data ?? []) as DeviceRow[],
    licenseEvents: (evtRes.data ?? []) as LicenseEventRow[],
    apiKeys: (keyRes.data ?? []) as ApiKeyRow[],
    entrophyChats: (chatsRes.data ?? []) as EntrophyChatRow[],
    entrophyMessages: (msgsRes.data ?? []) as EntrophyMessageRow[],
    aiMemories: (memRes.data ?? []) as AiMemoryRow[],
    downloadApps: (dAppRes.data ?? []) as DownloadAppRow[],
    downloadReleases: (dRelRes.data ?? []) as DownloadReleaseRow[],
    debugLogs: (dbgRes.data ?? []) as DebugLogRow[],
    notifications: (ntfRes.data ?? []) as NotificationRow[],
    notebooks: (nbRes.data ?? []) as NotebookRow[],
    notes: (noteRes.data ?? []) as NoteRow[],
    downloadEvents: (dlEvRes.data ?? []) as DownloadEventRow[],
  };
}

// ---------- helpers de rango y formato ----------

export function inRange(iso: string | null | undefined, ctx: ReportCtx): boolean {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  if (ctx.from && t < ctx.from.getTime()) return false;
  if (ctx.to && t > ctx.to.getTime() + 86399999) return false;
  return true;
}

export function periodLabel(ctx: ReportCtx): string {
  const f = (d: Date) =>
    d.toLocaleDateString('es-VE', { day: '2-digit', month: '2-digit', year: 'numeric' });
  if (ctx.from && ctx.to) return `${f(ctx.from)} → ${f(ctx.to)}`;
  if (ctx.from) return `Desde ${f(ctx.from)}`;
  if (ctx.to) return `Hasta ${f(ctx.to)}`;
  return 'Todo el historial';
}

export function money(v: number | null | undefined, currency = 'USD'): string {
  if (v === null || v === undefined) return '—';
  return `${currency} ${Number(v).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Suma montos agrupando por moneda (los reportes pueden mezclar USD/VES). */
export function sumByCurrency<T>(items: T[], pick: (x: T) => { amount: number | null; currency: string } | null): Map<string, number> {
  const map = new Map<string, number>();
  for (const it of items) {
    const p = pick(it);
    if (!p || p.amount === null || p.amount === undefined) continue;
    map.set(p.currency, (map.get(p.currency) ?? 0) + Number(p.amount));
  }
  return map;
}

export function fmtMoneyMap(map: Map<string, number>): string {
  if (!map.size) return '—';
  return [...map.entries()].map(([c, s]) => money(s, c)).join(' · ');
}

export function num(v: number | null | undefined): string {
  if (v === null || v === undefined) return '—';
  return Number(v).toLocaleString('es-VE', { maximumFractionDigits: 1 });
}

export function pct(part: number, total: number): string {
  if (!total) return '—';
  return `${((part / total) * 100).toFixed(1)}%`;
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('es-VE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function monthKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export function monthLabel(key: string): string {
  const [y, m] = key.split('-').map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

export function opName(operators: Operator[], id: string | null | undefined): string {
  if (!id) return '—';
  const op = operators.find((o) => o.id === id);
  return op?.full_name || op?.email || '—';
}
