import type { SupabaseClient } from '@supabase/supabase-js';
import {
  approveLicense,
  createClientRecord,
  createQuote,
  extendLicense,
  issueLicense,
  loseQuote,
  reactivateLicense,
  registerPayment,
  renewLicense,
  rejectLicense,
  revokeLicense,
  sendQuote,
  suspendLicense,
  winQuote,
  type ClientInput,
  type IssueLicenseInput,
  type QuoteInput,
} from '../actions';
import type { Operator } from '../lib';
import { runDebugCheck } from '../debug/actions';

// ---------------------------------------------------------------
// Herramientas de Entrophy (asistente IA del panel)
// Solo se importa desde route handlers del servidor — nunca del cliente.
// ---------------------------------------------------------------

export interface ToolContext {
  supabase: SupabaseClient;
  operator: Operator;
  // true si la sesión ya verificó TOTP (AAL2): permite ver datos sensibles.
  elevated: boolean;
}

// ---------- Enmascarado de datos sensibles ----------
// Sin TOTP la IA solo ve versiones enmascaradas de claves de
// licencia, RIF, emails, teléfonos e IDs de dispositivo.

export const NEEDS_TOTP = '__needs_totp' as const;

const maskLicenseKey = (k: string) =>
  k.length > 14 ? `${k.slice(0, 9)}••••${k.slice(-4)}` : '••••••••';
const maskRif = (r: string | null | undefined) =>
  r ? `${r.slice(0, 2)}${'•'.repeat(Math.max(r.length - 3, 3))}${r.slice(-1)}` : r;
const maskEmail = (e: string | null | undefined) => {
  if (!e) return e;
  const [user, domain] = e.split('@');
  return domain ? `${user?.slice(0, 1) ?? ''}***@${domain}` : '***';
};
const maskPhone = (p: string | null | undefined) =>
  p && p.length > 4 ? `••••${p.slice(-4)}` : p ? '••••' : p;
const maskId = (id: string | null | undefined) =>
  id && id.length > 8 ? `${id.slice(0, 4)}••••${id.slice(-4)}` : id ? '••••' : id;

// Marca el resultado para que la ruta ofrezca verificación TOTP.
function sensitive<T extends object>(data: T, ctx: ToolContext): T & { [NEEDS_TOTP]?: true } {
  return ctx.elevated ? data : { ...data, [NEEDS_TOTP]: true };
}

// Enmascara recursivamente campos sensibles dentro de objetos/jsonb
// (payloads de eventos, datos fiscales, etc.) cuando no hay TOTP.
const SENSITIVE_FIELD = /rif|email|phone|license_key|device_id|payment_ref|address|fiscal|secret|token|hash/i;
function maskDeep(value: unknown, ctx: ToolContext): unknown {
  if (ctx.elevated || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v) => maskDeep(v, ctx));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] =
      typeof v === 'string' && SENSITIVE_FIELD.test(k)
        ? maskId(v)
        : maskDeep(v, ctx);
  }
  return out;
}

const lim = (n = 10) => Math.min(Math.max(n, 1), 50);

// ---------- Catálogo de descargas (solo rol admin) ----------

function requireAdminAi(ctx: ToolContext) {
  if (ctx.operator.role !== 'admin') {
    throw new Error('Esta acción del catálogo de descargas requiere rol de administrador.');
  }
}

function slugifyAi(s: string) {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

async function findDownloadSuite(ctx: ToolContext, name: string) {
  const { data } = await ctx.supabase
    .from('download_suites')
    .select('id, name, tagline')
    .ilike('name', `%${name.trim()}%`)
    .limit(5);
  if (!data?.length) throw new Error(`No encontré la suite "${name}"`);
  if (data.length > 1) {
    throw new Error(`Varias suites coinciden: ${data.map((s) => s.name).join(', ')}`);
  }
  return data[0];
}

async function findDownloadApp(ctx: ToolContext, nameOrSlug: string) {
  const q = nameOrSlug.trim();
  const { data } = await ctx.supabase
    .from('download_apps')
    .select('id, suite_id, name, slug, tagline, category, status, visibility, icon_url, logo_url, sort_order')
    .or(`slug.eq.${slugifyAi(q)},name.ilike.%${q}%`)
    .limit(5);
  if (!data?.length) throw new Error(`No encontré la app de descargas "${nameOrSlug}"`);
  if (data.length > 1) {
    throw new Error(`Varias apps coinciden: ${data.map((a) => a.name).join(', ')}`);
  }
  return data[0];
}

async function findDownloadRelease(
  ctx: ToolContext,
  appId: string,
  platform: string,
  version?: string,
) {
  let query = ctx.supabase
    .from('download_releases')
    .select('*')
    .eq('app_id', appId)
    .eq('platform', platform)
    .order('created_at', { ascending: false })
    .limit(10);
  if (version) query = query.eq('version', version);
  const { data } = await query;
  if (!data?.length) {
    throw new Error(`No hay releases para esa app en ${platform}${version ? ` v${version}` : ''}`);
  }
  return data;
}

// ---------- Resolvers ----------

async function findLicense(ctx: ToolContext, key: string) {
  let query = ctx.supabase.from('v_licenses').select('*').limit(5);
  const q = key.trim();
  if (q.includes('•')) {
    // Clave enmascarada (ej. "VLVT-V2QS••••KYXH"): filtrar por prefijo y sufijo
    const parts = q
      .split('•')
      .map((s) => s.replace(/[^a-zA-Z0-9-]/g, ''))
      .filter(Boolean);
    const prefix = parts[0] ?? '';
    const suffix = parts[parts.length - 1] ?? '';
    if (prefix) query = query.ilike('license_key', `${prefix}%`);
    if (suffix && suffix !== prefix) query = query.ilike('license_key', `%${suffix}`);
  } else {
    query = query.ilike('license_key', `%${q}%`);
  }
  const { data } = await query;
  if (!data?.length) throw new Error(`No encontré licencia que coincida con "${key}"`);
  if (data.length > 1) {
    throw new Error(
      `Varias licencias coinciden: ${data.map((l) => l.license_key).join(', ')}. Sé más específico.`,
    );
  }
  return data[0];
}

async function findQuote(ctx: ToolContext, num: string) {
  const { data } = await ctx.supabase
    .from('v_quotes')
    .select('*')
    .ilike('quote_number', `%${num.trim().replace(/^COT-?/i, '')}%`)
    .limit(5);
  if (!data?.length) throw new Error(`No encontré cotización "${num}"`);
  if (data.length > 1) {
    throw new Error(`Varias cotizaciones coinciden: ${data.map((q) => q.quote_number).join(', ')}`);
  }
  return data[0];
}

async function findClient(ctx: ToolContext, rifOrName: string) {
  const q = rifOrName.trim();
  const { data } = await ctx.supabase
    .from('clients')
    .select('id, rif, name, legal_name, email, phone, active')
    .or(`rif.ilike.%${q}%,name.ilike.%${q}%`)
    .limit(5);
  if (!data?.length) throw new Error(`No encontré cliente "${q}"`);
  if (data.length > 1) {
    throw new Error(`Varios clientes coinciden: ${data.map((c) => `${c.name} (${c.rif})`).join(', ')}`);
  }
  return data[0];
}

async function findProduct(ctx: ToolContext, name: string) {
  const q = name.trim();
  const { data } = await ctx.supabase
    .from('products')
    .select('id, code, name')
    .eq('active', true)
    .or(`name.ilike.%${q}%,code.ilike.%${q}%`)
    .limit(5);
  if (!data?.length) throw new Error(`No encontré producto "${q}" en el catálogo`);
  if (data.length > 1) {
    throw new Error(`Varios productos coinciden: ${data.map((p) => p.name).join(', ')}`);
  }
  return data[0];
}

// ---------- Workspace: chats, cuadernos y notas ----------

interface WsChatRow {
  id: string;
  name: string | null;
  created_by: string;
  created_at: string;
  members: { operator_id: string; name: string | null }[];
}

// Chats donde el operador actual es miembro, con nombres de miembros.
async function myChats(ctx: ToolContext): Promise<WsChatRow[]> {
  const { data: mem } = await ctx.supabase
    .from('chat_members')
    .select('chat_id')
    .eq('operator_id', ctx.operator.id);
  const ids = (mem ?? []).map((m) => m.chat_id);
  if (!ids.length) return [];
  const { data: chats } = await ctx.supabase
    .from('chats')
    .select('id, name, created_by, created_at')
    .in('id', ids);
  const { data: allMem } = await ctx.supabase
    .from('chat_members')
    .select('chat_id, operator_id, operators(full_name, email)')
    .in('chat_id', ids);
  const byChat = new Map<string, { operator_id: string; name: string | null }[]>();
  for (const m of allMem ?? []) {
    const op = m.operators as unknown as { full_name: string; email: string } | null;
    const list = byChat.get(m.chat_id) ?? [];
    list.push({ operator_id: m.operator_id, name: op?.full_name || op?.email || null });
    byChat.set(m.chat_id, list);
  }
  return (chats ?? []).map((c) => ({ ...c, members: byChat.get(c.id) ?? [] }));
}

function chatDisplayName(chat: WsChatRow, meId: string): string {
  if (chat.name) return chat.name;
  const other = chat.members.find((m) => m.operator_id !== meId);
  return other?.name ?? 'Chat directo';
}

async function findChat(ctx: ToolContext, ref: string): Promise<WsChatRow> {
  const chats = await myChats(ctx);
  const q = ref.trim().toLowerCase();
  const exact = chats.find((c) => c.id === ref.trim());
  if (exact) return exact;
  const matches = chats.filter((c) => {
    const name = chatDisplayName(c, ctx.operator.id).toLowerCase();
    return name.includes(q) || c.members.some((m) => m.name?.toLowerCase().includes(q));
  });
  if (!matches.length) throw new Error(`No encontré un chat tuyo que coincida con "${ref}"`);
  if (matches.length > 1) {
    throw new Error(
      `Varios chats coinciden: ${matches.map((c) => chatDisplayName(c, ctx.operator.id)).join(', ')}. Sé más específico.`,
    );
  }
  return matches[0];
}

async function findNote(ctx: ToolContext, ref: string) {
  const q = ref.trim();
  const { data } = await ctx.supabase
    .from('notes')
    .select('id, title, content, notebook_id, owner_id, updated_at')
    .ilike('title', `%${q}%`)
    .order('updated_at', { ascending: false })
    .limit(5);
  if (!data?.length) throw new Error(`No encontré nota "${q}" a la que tengas acceso`);
  if (data.length > 1) {
    throw new Error(`Varias notas coinciden: ${data.map((n) => n.title).join(', ')}. Sé más específico.`);
  }
  return data[0];
}

async function findNotebook(ctx: ToolContext, ref: string) {
  const q = ref.trim();
  const { data } = await ctx.supabase
    .from('notebooks')
    .select('id, title, description, owner_id')
    .ilike('title', `%${q}%`)
    .limit(5);
  if (!data?.length) throw new Error(`No encontré cuaderno "${q}"`);
  if (data.length > 1) {
    throw new Error(`Varios cuadernos coinciden: ${data.map((n) => n.title).join(', ')}. Sé más específico.`);
  }
  return data[0];
}

// ---------------------------------------------------------------
// HERRAMIENTAS DE LECTURA (consultan la DB con los permisos del operador)
// ---------------------------------------------------------------

const READ_TOOLS: Record<string, (args: Record<string, unknown>, ctx: ToolContext) => Promise<unknown>> = {
  async resumen_general(_a, ctx) {
    const { supabase } = ctx;
    const [clientsTotal, activeLicClients, lics, quotes, devices] = await Promise.all([
      // Clientes registrados en total (solo contexto).
      supabase.from('clients').select('id', { count: 'exact', head: true }),
      // Misma regla de negocio que el Resumen del panel: "cliente
      // activo" = posee al menos una licencia vigente
      // (effective_status='active'). Conteo de client_id distintos,
      // nunca el flag active ni un status aislado.
      supabase.from('v_licenses').select('client_id').eq('effective_status', 'active').limit(10000),
      supabase.from('v_licenses').select('effective_status'),
      supabase.from('v_quotes').select('effective_status, total, currency'),
      supabase.from('v_devices').select('connection_status'),
    ]);
    const countBy = (rows: { effective_status: string }[] | null) => {
      const m: Record<string, number> = {};
      (rows ?? []).forEach((r) => (m[r.effective_status] = (m[r.effective_status] ?? 0) + 1));
      return m;
    };
    const quoteTotals: Record<string, number> = {};
    (quotes.data ?? []).forEach((q) => {
      if (q.effective_status === 'won') {
        quoteTotals[q.currency] = (quoteTotals[q.currency] ?? 0) + Number(q.total);
      }
    });
    const devCount: Record<string, number> = {};
    (devices.data ?? []).forEach((d) => {
      devCount[d.connection_status] = (devCount[d.connection_status] ?? 0) + 1;
    });
    const activeClientIds = new Set(
      (activeLicClients.data ?? [])
        .map((l) => (l as { client_id: string | null }).client_id)
        .filter((id): id is string => Boolean(id)),
    );
    return {
      clientes_activos: activeClientIds.size,
      clientes_registrados: clientsTotal.count ?? 0,
      licencias_por_estado: countBy(lics.data as { effective_status: string }[] | null),
      cotizaciones_por_estado: countBy(quotes.data as { effective_status: string }[] | null),
      cotizaciones_ganadas_por_moneda: quoteTotals,
      dispositivos_por_conexion: devCount,
    };
  },

  async buscar_cliente(args, ctx) {
    const q = String(args.q ?? '').trim();
    if (!q) throw new Error('Falta el término de búsqueda');
    const { data } = await ctx.supabase
      .from('clients')
      .select('id, rif, name, legal_name, email, phone, active')
      .or(`rif.ilike.%${q}%,name.ilike.%${q}%,legal_name.ilike.%${q}%`)
      .limit(lim(Number(args.limite)));
    const rows = (data ?? []).map((c) =>
      ctx.elevated
        ? c
        : { ...c, rif: maskRif(c.rif), email: maskEmail(c.email), phone: maskPhone(c.phone) },
    );
    return sensitive({ clientes: rows }, ctx);
  },

  async listar_licencias(args, ctx) {
    let query = ctx.supabase
      .from('v_licenses')
      .select(
        'license_key, product_name, client_name, client_rif, effective_status, expires_at, days_remaining, amount, currency, payment_status',
      )
      .order('created_at', { ascending: false })
      .limit(lim(Number(args.limite) || 10));
    if (args.estado) query = query.eq('effective_status', String(args.estado));
    if (args.buscar) {
      const b = String(args.buscar);
      query = query.or(`license_key.ilike.%${b}%,client_name.ilike.%${b}%,client_rif.ilike.%${b}%`);
    }
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    const rows = (data ?? []).map((l) =>
      ctx.elevated
        ? l
        : { ...l, license_key: maskLicenseKey(l.license_key), client_rif: maskRif(l.client_rif) },
    );
    return sensitive({ licencias: rows }, ctx);
  },

  async alertas_cobranza(_a, ctx) {
    const { data } = await ctx.supabase
      .from('v_licenses')
      .select(
        'license_key, client_name, client_rif, effective_status, expires_at, days_remaining, amount, currency, payment_status, payment_due_at',
      )
      .or('payment_status.in.(pending,overdue),effective_status.in.(expiring_soon,expired)')
      .order('expires_at', { ascending: true })
      .limit(20);
    const rows = (data ?? []).map((l) =>
      ctx.elevated
        ? l
        : { ...l, license_key: maskLicenseKey(l.license_key), client_rif: maskRif(l.client_rif) },
    );
    return sensitive({ alertas: rows }, ctx);
  },

  async cotizaciones_resumen(args, ctx) {
    let query = ctx.supabase
      .from('v_quotes')
      .select('quote_number, client_name, prospect_name, effective_status, total, currency, valid_until, days_to_expiry')
      .order('created_at', { ascending: false })
      .limit(lim(Number(args.limite) || 15));
    if (args.estado) query = query.eq('effective_status', String(args.estado));
    const { data } = await query;
    return { cotizaciones: data ?? [] };
  },

  async dispositivos_resumen(args, ctx) {
    let query = ctx.supabase
      .from('v_devices')
      .select('device_name, device_id, status, connection, last_seen_at, product_name, client_name, license_key')
      .order('last_seen_at', { ascending: false, nullsFirst: false })
      .limit(lim(Number(args.limite) || 30));
    if (args.estado) query = query.eq('connection', String(args.estado));
    if (args.buscar) {
      const b = String(args.buscar);
      query = query.or(`client_name.ilike.%${b}%,product_name.ilike.%${b}%,device_name.ilike.%${b}%`);
    }
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    const rows = (data ?? []).map((d) =>
      ctx.elevated
        ? d
        : { ...d, license_key: maskLicenseKey(d.license_key), device_id: maskId(d.device_id) },
    );
    return sensitive({ dispositivos: rows }, ctx);
  },

  async ventas_resumen(args, ctx) {
    const meses = Math.min(Math.max(Number(args.meses) || 12, 1), 36);
    const desde = new Date();
    desde.setMonth(desde.getMonth() - meses);
    const { data } = await ctx.supabase
      .from('licenses')
      .select('created_at, amount, currency, duration_days')
      .gte('created_at', desde.toISOString());
    const porMes: Record<string, Record<string, { licencias: number; monto: number }>> = {};
    (data ?? []).forEach((l) => {
      const mes = l.created_at.slice(0, 7);
      const cur = l.currency ?? 'USD';
      porMes[mes] ??= {};
      porMes[mes][cur] ??= { licencias: 0, monto: 0 };
      porMes[mes][cur].licencias += 1;
      porMes[mes][cur].monto += Number(l.amount ?? 0);
    });
    return { meses, ventas_por_mes: porMes };
  },

  // ---- Workspace ----
  async workspace_resumen(_a, ctx) {
    const [chats, notebooks, notes] = await Promise.all([
      myChats(ctx),
      ctx.supabase.from('notebooks').select('id', { count: 'exact', head: true }),
      ctx.supabase.from('notes').select('id', { count: 'exact', head: true }),
    ]);
    return {
      chats_activos: chats.length,
      cuadernos_visibles: notebooks.count ?? 0,
      notas_visibles: notes.count ?? 0,
    };
  },

  async listar_chats(_a, ctx) {
    const chats = await myChats(ctx);
    const out = [];
    for (const c of chats.slice(0, 20)) {
      const { data: last } = await ctx.supabase
        .from('chat_messages')
        .select('body, created_at, author_id, operators(full_name)')
        .eq('chat_id', c.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      out.push({
        chat: chatDisplayName(c, ctx.operator.id),
        miembros: c.members.map((m) => m.name).filter(Boolean),
        ultimo_mensaje: last
          ? {
              de: (last.operators as unknown as { full_name: string } | null)?.full_name ?? null,
              texto: last.body.slice(0, 120),
              fecha: last.created_at,
            }
          : null,
      });
    }
    return { chats: out };
  },

  async leer_chat(args, ctx) {
    const chat = await findChat(ctx, String(args.chat ?? ''));
    const limite = lim(Number(args.limite) || 20);
    const { data } = await ctx.supabase
      .from('chat_messages')
      .select('body, created_at, author_id, operators(full_name)')
      .eq('chat_id', chat.id)
      .order('created_at', { ascending: false })
      .limit(limite);
    const messages = (data ?? [])
      .reverse()
      .map((m) => ({
        de: (m.operators as unknown as { full_name: string } | null)?.full_name ?? 'Operador',
        texto: m.body,
        fecha: m.created_at,
      }));
    return { chat: chatDisplayName(chat, ctx.operator.id), mensajes: messages };
  },

  async listar_notas(args, ctx) {
    let q = ctx.supabase
      .from('notes')
      .select('id, title, notebook_id, updated_at, operators!notes_owner_id_fkey(full_name)')
      .order('updated_at', { ascending: false })
      .limit(lim(Number(args.limite) || 15));
    if (args.buscar) q = q.ilike('title', `%${String(args.buscar)}%`);
    const { data } = await q;
    return {
      notas: (data ?? []).map((n) => ({
        titulo: n.title,
        dueno: (n.operators as unknown as { full_name: string } | null)?.full_name ?? null,
        cuaderno_id: n.notebook_id,
        actualizada: n.updated_at,
      })),
    };
  },

  async leer_nota(args, ctx) {
    const note = await findNote(ctx, String(args.nota ?? ''));
    const { data: comments } = await ctx.supabase
      .from('note_comments')
      .select('body, created_at, operators(full_name)')
      .eq('note_id', note.id)
      .order('created_at', { ascending: true })
      .limit(20);
    return {
      titulo: note.title,
      contenido: note.content,
      actualizada: note.updated_at,
      comentarios: (comments ?? []).map((c) => ({
        de: (c.operators as unknown as { full_name: string } | null)?.full_name ?? 'Operador',
        texto: c.body,
        fecha: c.created_at,
      })),
    };
  },

  async listar_cuadernos(_a, ctx) {
    const { data } = await ctx.supabase
      .from('notebooks')
      .select('id, title, description, updated_at')
      .order('updated_at', { ascending: false })
      .limit(20);
    return { cuadernos: data ?? [] };
  },

  // ---- Cobertura completa del panel ----

  async listar_productos(_a, ctx) {
    const { data: prods } = await ctx.supabase
      .from('products')
      .select('id, code, name, version, active, description')
      .order('name');
    const [{ data: lics }, { data: devs }] = await Promise.all([
      ctx.supabase.from('licenses').select('product_id'),
      ctx.supabase.from('license_devices').select('product_id, status'),
    ]);
    const licCount = new Map<string, number>();
    (lics ?? []).forEach((l) => {
      if (l.product_id) licCount.set(l.product_id, (licCount.get(l.product_id) ?? 0) + 1);
    });
    const devCount = new Map<string, number>();
    (devs ?? []).forEach((d) => {
      if (d.status === 'active' && d.product_id) {
        devCount.set(d.product_id, (devCount.get(d.product_id) ?? 0) + 1);
      }
    });
    return {
      productos: (prods ?? []).map((p) => ({
        ...p,
        licencias_emitidas: licCount.get(p.id ?? '') ?? 0,
        dispositivos_activos: devCount.get(p.id ?? '') ?? 0,
      })),
    };
  },

  async detalle_cliente(args, ctx) {
    const client = await findClient(ctx, String(args.cliente ?? ''));
    const { data: lics } = await ctx.supabase
      .from('v_licenses')
      .select(
        'id, license_key, product_name, effective_status, expires_at, days_remaining, amount, currency, payment_status, payment_due_at',
      )
      .eq('client_id', client.id)
      .order('created_at', { ascending: false })
      .limit(20);
    const licIds = (lics ?? []).map((l) => l.id).filter(Boolean) as string[];
    let deviceCount = 0;
    if (licIds.length) {
      const { count } = await ctx.supabase
        .from('license_devices')
        .select('id', { count: 'exact', head: true })
        .in('license_id', licIds)
        .eq('status', 'active');
      deviceCount = count ?? 0;
    }
    const licRows = (lics ?? []).map((l) =>
      ctx.elevated
        ? l
        : {
            ...l,
            license_key: maskLicenseKey((l as { license_key: string }).license_key),
          },
    );
    return sensitive(
      {
        cliente: {
          id: client.id,
          rif: client.rif,
          nombre: client.name,
          razon_social: client.legal_name,
          email: client.email,
          telefono: client.phone,
          activo: client.active,
        },
        dispositivos_activos: deviceCount,
        licencias: licRows,
      },
      ctx,
    );
  },

  async detalle_licencia(args, ctx) {
    const lic = await findLicense(ctx, String(args.licencia ?? ''));
    const [{ data: devices }, { data: events }] = await Promise.all([
      ctx.supabase
        .from('v_devices')
        .select('device_name, device_id, status, connection, last_seen_at, activated_at')
        .eq('license_id', lic.id),
      ctx.supabase
        .from('license_events')
        .select('action, payload, created_at')
        .eq('license_id', lic.id)
        .order('created_at', { ascending: false })
        .limit(10),
    ]);
    const devRows = (devices ?? []).map((d) =>
      ctx.elevated ? d : { ...d, device_id: maskId(d.device_id) },
    );
    const evRows = (events ?? []).map((e) => ({
      accion: e.action,
      fecha: e.created_at,
      detalle: ctx.elevated ? e.payload : maskDeep(e.payload, ctx),
    }));
    const base = {
      licencia: {
        clave: lic.license_key,
        producto: lic.product_name,
        cliente: lic.client_name,
        rif: lic.client_rif,
        estado: lic.effective_status,
        estado_registro: lic.status,
        emitida: lic.created_at,
        inicio: lic.starts_at,
        vence: lic.expires_at,
        dias_restantes: lic.days_remaining,
        duracion_dias: lic.duration_days,
        monto: lic.amount,
        moneda: lic.currency,
        condicion_pago: lic.payment_condition,
        estado_pago: lic.payment_status,
        referencia_pago: lic.payment_ref,
        vence_pago: lic.payment_due_at,
        max_dispositivos: lic.max_devices,
        notas: lic.notes,
        creada_por: lic.created_by_name,
        aprobada_por: lic.approved_by_name,
      },
      dispositivos: devRows,
      eventos_recientes: evRows,
    };
    if (!ctx.elevated) {
      base.licencia.clave = maskLicenseKey(lic.license_key);
      base.licencia.rif = maskRif(lic.client_rif);
      if (lic.payment_ref) base.licencia.referencia_pago = maskId(lic.payment_ref);
    }
    return sensitive(base, ctx);
  },

  async resumen_cobranza(_a, ctx) {
    const { data } = await ctx.supabase
      .from('v_licenses')
      .select(
        'license_key, client_name, client_rif, amount, currency, payment_status, payment_due_at, effective_status, expires_at',
      )
      .in('payment_status', ['pending', 'overdue'])
      .order('payment_due_at', { ascending: true, nullsFirst: false })
      .limit(100);
    const now = Date.now();
    const porMoneda: Record<string, { total: number; count: number }> = {};
    const aging: Record<string, Record<string, number>> = {
      corriente: {},
      '1-30': {},
      '31-60': {},
      '61-90': {},
      '+90': {},
    };
    const rows = (data ?? []).map((l) => {
      const cur = l.currency ?? 'USD';
      const amt = Number(l.amount ?? 0);
      porMoneda[cur] ??= { total: 0, count: 0 };
      porMoneda[cur].total += amt;
      porMoneda[cur].count += 1;
      let bucket = 'corriente';
      if (l.payment_due_at) {
        const days = Math.floor((now - new Date(l.payment_due_at).getTime()) / 86400000);
        bucket =
          days <= 0 ? 'corriente' : days <= 30 ? '1-30' : days <= 60 ? '31-60' : days <= 90 ? '61-90' : '+90';
      }
      aging[bucket][cur] = (aging[bucket][cur] ?? 0) + amt;
      return ctx.elevated
        ? l
        : { ...l, license_key: maskLicenseKey(l.license_key), client_rif: maskRif(l.client_rif) };
    });
    return sensitive(
      { cuentas_por_cobrar: porMoneda, aging_por_moneda: aging, detalle: rows.slice(0, 25) },
      ctx,
    );
  },

  async top_productos(args, ctx) {
    const { data } = await ctx.supabase
      .from('v_licenses')
      .select('product_name, amount, currency, effective_status')
      .limit(2000);
    const porProducto: Record<
      string,
      { licencias: number; vigentes: number; montos: Record<string, number> }
    > = {};
    (data ?? []).forEach((l) => {
      const name = l.product_name ?? 'Sin producto';
      porProducto[name] ??= { licencias: 0, vigentes: 0, montos: {} };
      porProducto[name].licencias += 1;
      if (l.effective_status === 'active' || l.effective_status === 'expiring_soon') {
        porProducto[name].vigentes += 1;
      }
      const cur = l.currency ?? 'USD';
      porProducto[name].montos[cur] = (porProducto[name].montos[cur] ?? 0) + Number(l.amount ?? 0);
    });
    const top = Object.entries(porProducto)
      .sort((a, b) => b[1].licencias - a[1].licencias)
      .slice(0, lim(Number(args.limite) || 10));
    return { productos: Object.fromEntries(top) };
  },

  async listar_api_keys(_a, ctx) {
    if (ctx.operator.role !== 'admin') {
      return { error: 'Solo los administradores pueden ver las claves de API.' };
    }
    const { data } = await ctx.supabase
      .from('api_keys')
      .select('name, key_prefix, scopes, active, last_used_at, created_at')
      .order('created_at', { ascending: false })
      .limit(20);
    const rows = (data ?? []).map((k) => ({
      ...k,
      key_prefix: ctx.elevated ? k.key_prefix : maskId(k.key_prefix),
    }));
    return sensitive({ api_keys: rows }, ctx);
  },

  async listar_operadores(_a, ctx) {
    const { data } = await ctx.supabase
      .from('operators')
      .select('full_name, first_name, last_name, email, role, job_title, active, created_at')
      .order('created_at', { ascending: true });
    const rows = (data ?? []).map((o) =>
      ctx.elevated ? o : { ...o, email: maskEmail(o.email) },
    );
    return sensitive({ operadores: rows }, ctx);
  },

  // ---- Catálogo de descargas (público del sitio) ----
  async catalogo_descargas(args, ctx) {
    requireAdminAi(ctx);
    const [{ data: suites }, { data: apps }, { data: releases }] = await Promise.all([
      ctx.supabase
        .from('download_suites')
        .select('id, name, tagline, sort_order')
        .order('sort_order'),
      ctx.supabase
        .from('download_apps')
        .select('id, suite_id, name, slug, tagline, category, status, visibility, icon_url, logo_url, sort_order')
        .order('sort_order'),
      ctx.supabase
        .from('download_releases')
        .select(
          'id, app_id, platform, version, label, format, channel, file_url, file_size_bytes, sha256, notes, requirements, network, hardware, button_label, is_active, is_default, sort_order',
        )
        .order('sort_order')
        .order('created_at', { ascending: false }),
    ]);

    const filtro = args.app ? String(args.app).toLowerCase() : null;
    const appsFiltradas = (apps ?? []).filter(
      (a) => !filtro || a.name.toLowerCase().includes(filtro) || a.slug.includes(slugifyAi(filtro)),
    );
    const appIds = new Set(appsFiltradas.map((a) => a.id));
    const releasesFiltradas = (releases ?? []).filter((r) => appIds.has(r.app_id));

    const porApp = new Map<string, typeof releasesFiltradas>();
    for (const r of releasesFiltradas) {
      const list = porApp.get(r.app_id) ?? [];
      list.push(r);
      porApp.set(r.app_id, list);
    }

    const tree = (suites ?? [])
      .map((s) => ({
        suite: s.name,
        tagline: s.tagline,
        apps: appsFiltradas
          .filter((a) => a.suite_id === s.id)
          .map((a) => ({
            nombre: a.name,
            slug: a.slug,
            tagline: a.tagline,
            categoria: a.category,
            estado: a.status,
            visibilidad: a.visibility,
            icono: a.icon_url,
            builds: (porApp.get(a.id) ?? []).map((r) => ({
              plataforma: r.platform,
              version: r.version,
              etiqueta: r.label,
              formato: r.format,
              canal: r.channel,
              archivo: r.file_url,
              tamano_bytes: r.file_size_bytes,
              sha256: r.sha256,
              notas: r.notes,
              requisitos: r.requirements,
              red: r.network,
              hardware: r.hardware,
              boton: r.button_label,
              activa: r.is_active,
              por_defecto: r.is_default,
            })),
          })),
      }))
      .filter((s) => s.apps.length > 0);

    const sinSuite = appsFiltradas.filter((a) => !a.suite_id);
    return {
      suites: tree,
      ...(sinSuite.length
        ? {
            apps_sin_suite: sinSuite.map((a) => ({
              nombre: a.name,
              slug: a.slug,
              visibilidad: a.visibility,
            })),
          }
        : {}),
    };
  },

  // ---- Debug (solo admin) ----
  async logs_debug(args, ctx) {
    requireAdminAi(ctx);
    let query = ctx.supabase
      .from('debug_logs')
      .select('created_at, source, level, message, meta')
      .order('created_at', { ascending: false })
      .limit(lim(Number(args.limite) || 30));
    if (args.fuente) query = query.eq('source', String(args.fuente));
    if (args.nivel) query = query.eq('level', String(args.nivel));
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    let rows = data ?? [];
    if (args.buscar) {
      const q = String(args.buscar).toLowerCase();
      rows = rows.filter(
        (r) =>
          r.message.toLowerCase().includes(q) ||
          r.source.toLowerCase().includes(q) ||
          JSON.stringify(r.meta ?? {}).toLowerCase().includes(q),
      );
    }
    return { eventos: rows };
  },
};

// ---------------------------------------------------------------
// ACCIONES SEGURAS (se ejecutan directo; el operador ya está autenticado)
// ---------------------------------------------------------------

const SAFE_ACTIONS: Record<string, (args: Record<string, unknown>, ctx: ToolContext) => Promise<unknown>> = {
  async registrar_cliente(args) {
    const input: ClientInput = {
      rif: String(args.rif ?? '').trim(),
      name: String(args.name ?? '').trim(),
      legal_name: args.legal_name ? String(args.legal_name) : undefined,
      email: args.email ? String(args.email) : undefined,
      phone: args.phone ? String(args.phone) : undefined,
      address: args.address ? String(args.address) : undefined,
      notes: args.notes ? String(args.notes) : undefined,
    };
    if (!input.rif || !input.name) throw new Error('rif y name son obligatorios');
    const c = await createClientRecord(input);
    return { ok: true, cliente: { id: c.id, rif: c.rif, name: c.name } };
  },

  async crear_cotizacion(args, ctx) {
    const rawItems = (args.items as Record<string, unknown>[] | undefined) ?? [];
    if (!rawItems.length) throw new Error('La cotización necesita al menos una línea');
    const items = [];
    for (const i of rawItems) {
      let product_id: string | null = null;
      if (i.product_name) product_id = (await findProduct(ctx, String(i.product_name))).id;
      items.push({
        product_id,
        description: String(i.description ?? i.product_name ?? '').trim(),
        quantity: Number(i.quantity) || 1,
        unit_price: Number(i.unit_price) || 0,
      });
    }
    const hasClient = Boolean(args.client_rif);
    const input: QuoteInput = {
      client_id: hasClient ? (await findClient(ctx, String(args.client_rif))).id : null,
      prospect_name: hasClient
        ? undefined
        : String(args.prospect_name ?? args.cliente ?? args.client_rif ?? '').trim() || undefined,
      prospect_rif: hasClient ? String(args.client_rif ?? '').trim() || undefined : undefined,
      validity_days: Number(args.validity_days) || 15,
      currency: args.currency ? String(args.currency) : undefined,
      tax_rate: args.tax_rate !== undefined ? Number(args.tax_rate) : undefined,
      notes: args.notes ? String(args.notes) : undefined,
      internal_notes: args.internal_notes ? String(args.internal_notes) : undefined,
      items,
    };
    // client_rif puede ser RIF o nombre; si no resolvió como client_id, usarlo como prospecto
    if (!input.client_id && !input.prospect_name && args.client_rif) {
      input.prospect_name = String(args.client_rif);
    }
    const q = await createQuote(input);
    return { ok: true, cotizacion: { id: q.id, quote_number: q.quote_number, total: q.total } };
  },

  async registrar_pago(args, ctx) {
    const lic = await findLicense(ctx, String(args.license_key ?? ''));
    await registerPayment(lic.id, {
      amount: args.amount !== undefined ? Number(args.amount) : undefined,
      payment_ref: args.payment_ref ? String(args.payment_ref) : undefined,
      notes: args.notes ? String(args.notes) : undefined,
    });
    return { ok: true, licencia: lic.license_key, pago: 'registrado' };
  },

  async enviar_cotizacion(args, ctx) {
    const q = await findQuote(ctx, String(args.quote_number ?? ''));
    if (q.status !== 'draft') throw new Error(`La cotización ${q.quote_number} no está en borrador`);
    await sendQuote(q.id);
    return { ok: true, cotizacion: q.quote_number, estado: 'enviada' };
  },

  // ---- Workspace ----
  async enviar_mensaje_chat(args, ctx) {
    const chat = await findChat(ctx, String(args.chat ?? ''));
    const body = String(args.mensaje ?? args.message ?? '').trim();
    if (!body) throw new Error('El mensaje está vacío');
    const { error } = await ctx.supabase.from('chat_messages').insert({
      chat_id: chat.id,
      author_id: ctx.operator.id,
      body: body.slice(0, 4000),
    });
    if (error) throw new Error(error.message);
    return { ok: true, chat: chatDisplayName(chat, ctx.operator.id) };
  },

  async crear_nota(args, ctx) {
    const title = String(args.titulo ?? args.title ?? '').trim();
    if (!title) throw new Error('La nota necesita un título');
    let notebook_id: string | null = null;
    if (args.cuaderno) {
      const nb = await findNotebook(ctx, String(args.cuaderno));
      const { data: perm } = await ctx.supabase.rpc('notebook_perm', { p_notebook: nb.id });
      if (perm !== 'owner' && perm !== 'editor') {
        throw new Error(`No tienes permiso de edición en el cuaderno "${nb.title}"`);
      }
      notebook_id = nb.id;
    }
    const { data: note, error } = await ctx.supabase
      .from('notes')
      .insert({
        title,
        content: String(args.contenido ?? args.content ?? ''),
        notebook_id,
        owner_id: ctx.operator.id,
      })
      .select('id')
      .single();
    if (error) throw new Error(error.message);
    return { ok: true, nota: { id: note.id, titulo: title } };
  },

  async comentar_nota(args, ctx) {
    const note = await findNote(ctx, String(args.nota ?? ''));
    const body = String(args.comentario ?? args.comentario_texto ?? '').trim();
    if (!body) throw new Error('El comentario está vacío');
    const { error } = await ctx.supabase.from('note_comments').insert({
      note_id: note.id,
      author_id: ctx.operator.id,
      body: body.slice(0, 2000),
    });
    if (error) throw new Error(error.message);
    return { ok: true, nota: note.title };
  },

  async crear_cuaderno(args, ctx) {
    const title = String(args.titulo ?? args.title ?? '').trim();
    if (!title) throw new Error('El cuaderno necesita un título');
    const { data: nb, error } = await ctx.supabase
      .from('notebooks')
      .insert({
        title,
        description: String(args.descripcion ?? args.description ?? ''),
        owner_id: ctx.operator.id,
      })
      .select('id')
      .single();
    if (error) throw new Error(error.message);
    return { ok: true, cuaderno: { id: nb.id, titulo: title } };
  },

  async guardar_memoria(args, ctx) {
    const key = String(args.clave ?? args.key ?? '').trim().slice(0, 80);
    const value = String(args.valor ?? args.value ?? '').trim().slice(0, 1000);
    if (!key || !value) throw new Error('La memoria necesita clave y valor');
    const { error } = await ctx.supabase.from('ai_memories').upsert(
      {
        operator_id: ctx.operator.id,
        key,
        value,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'operator_id,key' },
    );
    if (error) throw new Error(error.message);
    return { ok: true, memoria: key };
  },

  // ---- Catálogo de descargas (solo admin) ----
  async crear_suite_descargas(args, ctx) {
    requireAdminAi(ctx);
    const name = String(args.nombre ?? args.name ?? '').trim();
    if (!name) throw new Error('La suite necesita un nombre');
    const { data, error } = await ctx.supabase
      .from('download_suites')
      .insert({
        name,
        tagline: args.tagline ? String(args.tagline) : null,
        sort_order: Number(args.orden) || 0,
      })
      .select('id')
      .single();
    if (error) throw new Error(error.message);
    return { ok: true, suite: { id: data.id, nombre: name } };
  },

  async crear_app_descarga(args, ctx) {
    requireAdminAi(ctx);
    const name = String(args.nombre ?? args.name ?? '').trim();
    if (!name) throw new Error('La app necesita un nombre');
    let suite_id: string | null = null;
    if (args.suite) suite_id = (await findDownloadSuite(ctx, String(args.suite))).id;
    const slug = slugifyAi(name);
    const { data, error } = await ctx.supabase
      .from('download_apps')
      .insert({
        suite_id,
        name,
        slug,
        tagline: args.tagline ? String(args.tagline) : null,
        category: args.categoria ? String(args.categoria) : 'app',
        status: ['available', 'coming_soon', 'beta'].includes(String(args.estado))
          ? String(args.estado)
          : 'available',
        visibility: 'draft',
        icon_url: args.icono ? String(args.icono) : null,
        logo_url: args.logo ? String(args.logo) : null,
        sort_order: Number(args.orden) || 0,
      })
      .select('id')
      .single();
    if (error) throw new Error(error.message);
    return {
      ok: true,
      app: { id: data.id, nombre: name, slug, visibilidad: 'draft' },
      nota: 'Creada como borrador. Usa cambiar_visibilidad_app_descarga para publicarla.',
    };
  },

  async actualizar_app_descarga(args, ctx) {
    requireAdminAi(ctx);
    const app = await findDownloadApp(ctx, String(args.app ?? args.aplicacion ?? ''));
    const patch: Record<string, unknown> = {};
    if (args.nombre !== undefined) patch.name = String(args.nombre);
    if (args.tagline !== undefined) patch.tagline = args.tagline ? String(args.tagline) : null;
    if (args.categoria !== undefined) patch.category = String(args.categoria);
    if (args.estado !== undefined && ['available', 'coming_soon', 'beta'].includes(String(args.estado))) {
      patch.status = String(args.estado);
    }
    if (args.icono !== undefined) patch.icon_url = args.icono ? String(args.icono) : null;
    if (args.logo !== undefined) patch.logo_url = args.logo ? String(args.logo) : null;
    if (args.orden !== undefined) patch.sort_order = Number(args.orden) || 0;
    if (!Object.keys(patch).length) throw new Error('No indicaste campos a actualizar');
    const { error } = await ctx.supabase.from('download_apps').update(patch).eq('id', app.id);
    if (error) throw new Error(error.message);
    return { ok: true, app: app.name, campos: Object.keys(patch) };
  },

  async guardar_release_descarga(args, ctx) {
    requireAdminAi(ctx);
    const app = await findDownloadApp(ctx, String(args.app ?? args.aplicacion ?? ''));
    const platform = String(args.plataforma ?? args.platform ?? '').trim().toLowerCase();
    if (!['windows', 'android', 'macos', 'linux', 'ios', 'web'].includes(platform)) {
      throw new Error('plataforma debe ser windows, android, macos, linux, ios o web');
    }
    const version = String(args.version ?? '').trim().replace(/^v/i, '');
    if (!version) throw new Error('La versión es obligatoria (ej. 1.0.0)');

    const existing = await findDownloadRelease(ctx, app.id, platform, version).catch(() => []);
    const patch: Record<string, unknown> = {
      app_id: app.id,
      platform,
      version,
      label: args.etiqueta ? String(args.etiqueta) : `${platform.toUpperCase()} · ${version}`,
      format: args.formato ? String(args.formato).toUpperCase() : null,
      channel: args.canal ? String(args.canal) : 'Descarga directa',
      file_url: args.archivo ? String(args.archivo) : existing[0]?.file_url ?? null,
      file_size_bytes: args.tamano_bytes !== undefined ? Number(args.tamano_bytes) : existing[0]?.file_size_bytes ?? null,
      sha256: args.sha256 ? String(args.sha256) : existing[0]?.sha256 ?? null,
      notes: args.notas ? String(args.notas) : existing[0]?.notes ?? null,
      requirements: args.requisitos ? String(args.requisitos) : existing[0]?.requirements ?? null,
      network: args.red ? String(args.red) : existing[0]?.network ?? null,
      hardware: args.hardware ? String(args.hardware) : existing[0]?.hardware ?? null,
      button_label: args.boton ? String(args.boton) : existing[0]?.button_label ?? null,
      is_active: args.activa !== undefined ? Boolean(args.activa) : existing[0]?.is_active ?? true,
      is_default: args.por_defecto !== undefined ? Boolean(args.por_defecto) : existing[0]?.is_default ?? false,
      sort_order: Number(args.orden) || 0,
    };

    // is_default es exclusivo por app+plataforma
    if (patch.is_default === true) {
      await ctx.supabase
        .from('download_releases')
        .update({ is_default: false })
        .eq('app_id', app.id)
        .eq('platform', platform);
    }

    const { error } = existing[0]
      ? await ctx.supabase.from('download_releases').update(patch).eq('id', existing[0].id)
      : await ctx.supabase.from('download_releases').insert(patch);
    if (error) throw new Error(error.message);
    return {
      ok: true,
      release: { app: app.name, plataforma: platform, version },
      accion: existing[0] ? 'actualizada' : 'creada',
    };
  },

  async eliminar_release_descarga(args, ctx) {
    requireAdminAi(ctx);
    const app = await findDownloadApp(ctx, String(args.app ?? args.aplicacion ?? ''));
    const platform = String(args.plataforma ?? args.platform ?? '').trim().toLowerCase();
    const version = String(args.version ?? '').trim().replace(/^v/i, '');
    const releases = await findDownloadRelease(ctx, app.id, platform, version || undefined);
    const target = releases[0];
    if (!target) throw new Error('No encontré esa versión');
    const { error } = await ctx.supabase.from('download_releases').delete().eq('id', target.id);
    if (error) throw new Error(error.message);
    return { ok: true, eliminado: { app: app.name, plataforma: platform, version: target.version } };
  },

  // ---- Debug (solo admin) ----
  async correr_test_debug(args, ctx) {
    requireAdminAi(ctx);
    const modulo = String(args.modulo ?? '').trim();
    const validos = [
      'supabase_ping',
      'descargas_catalog',
      'debug_logs_table',
      'auth_session',
      'vercel_blob',
      'entrophy_models',
      'entrophy_ping',
    ];
    if (!validos.includes(modulo)) {
      throw new Error(`Módulo inválido. Opciones: ${validos.join(', ')}`);
    }
    const result = await runDebugCheck(modulo);
    return { ok: result.ok, detalle: result.detail, ms: result.ms };
  },
};

// ---------------------------------------------------------------
// ACCIONES CRÍTICAS — no se ejecutan directo: requieren confirmación
// del operador con su código TOTP en la interfaz.
// ---------------------------------------------------------------

export interface CriticalActionDef {
  summary: (args: Record<string, unknown>, ctx: ToolContext) => Promise<string>;
  run: (args: Record<string, unknown>, ctx: ToolContext) => Promise<unknown>;
}

export const CRITICAL_ACTIONS: Record<string, CriticalActionDef> = {
  emitir_licencia: {
    async summary(args, ctx) {
      const client = args.client_rif ? await findClient(ctx, String(args.client_rif)) : null;
      const prod = args.product_name ? await findProduct(ctx, String(args.product_name)) : null;
      return `Emitir licencia${prod ? ` de ${prod.name}` : ''} para ${client ? `${client.name} (${client.rif})` : args.prospect_name ?? 'cliente nuevo'} — ${args.duration_days ?? '?'} días, ${args.payment_condition ?? 'cash'}`;
    },
    async run(args, ctx) {
      let client_id: string | undefined;
      if (args.client_rif) client_id = (await findClient(ctx, String(args.client_rif))).id;
      const product_id = args.product_name ? (await findProduct(ctx, String(args.product_name))).id : undefined;
      const input: IssueLicenseInput = {
        client_id,
        new_client: !client_id && args.new_client_name
          ? {
              rif: String(args.new_client_rif ?? 'PENDIENTE'),
              name: String(args.new_client_name),
              email: args.new_client_email ? String(args.new_client_email) : undefined,
              phone: args.new_client_phone ? String(args.new_client_phone) : undefined,
            }
          : undefined,
        product_id,
        duration_days: Number(args.duration_days),
        max_devices: args.max_devices !== undefined ? Number(args.max_devices) : 1,
        payment_condition: (args.payment_condition as 'cash' | 'credit') ?? 'cash',
        credit_days: args.credit_days !== undefined ? Number(args.credit_days) : undefined,
        amount: args.amount !== undefined ? Number(args.amount) : undefined,
        currency: args.currency ? String(args.currency) : undefined,
        payment_ref: args.payment_ref ? String(args.payment_ref) : undefined,
        notes: args.notes ? String(args.notes) : undefined,
      };
      const lic = await issueLicense(input);
      return { licencia: lic.license_key, estado: (lic as { status?: string }).status ?? 'active' };
    },
  },

  aprobar_licencia: {
    async summary(args) {
      return `Aprobar y emitir la licencia ${args.license_key}`;
    },
    async run(args, ctx) {
      const lic = await findLicense(ctx, String(args.license_key));
      await approveLicense(lic.id);
      return { licencia: lic.license_key, estado: 'aprobada' };
    },
  },

  rechazar_licencia: {
    async summary(args) {
      return `Rechazar la licencia ${args.license_key} — motivo: ${args.motivo ?? 'sin motivo'}`;
    },
    async run(args, ctx) {
      const lic = await findLicense(ctx, String(args.license_key));
      await rejectLicense(lic.id, String(args.motivo ?? 'Rechazada desde el asistente'));
      return { licencia: lic.license_key, estado: 'rechazada' };
    },
  },

  renovar_licencia: {
    async summary(args) {
      return `Renovar la licencia ${args.license_key} por ${args.duration_days ?? '?'} días`;
    },
    async run(args, ctx) {
      const lic = await findLicense(ctx, String(args.license_key));
      const nueva = await renewLicense(lic.id, {
        duration_days: Number(args.duration_days),
        payment_condition: args.payment_condition as 'cash' | 'credit' | undefined,
        credit_days: args.credit_days !== undefined ? Number(args.credit_days) : undefined,
        amount: args.amount !== undefined ? Number(args.amount) : undefined,
        payment_ref: args.payment_ref ? String(args.payment_ref) : undefined,
        notes: args.notes ? String(args.notes) : undefined,
      });
      return { licencia_anterior: lic.license_key, nueva_licencia: nueva.license_key };
    },
  },

  extender_licencia: {
    async summary(args) {
      return `Extender la licencia ${args.license_key} ${args.dias} días`;
    },
    async run(args, ctx) {
      const lic = await findLicense(ctx, String(args.license_key));
      await extendLicense(lic.id, Number(args.dias), args.motivo ? String(args.motivo) : undefined);
      return { licencia: lic.license_key, extendida_dias: Number(args.dias) };
    },
  },

  suspender_licencia: {
    async summary(args) {
      return `Suspender la licencia ${args.license_key} — motivo: ${args.motivo ?? 'sin motivo'}`;
    },
    async run(args, ctx) {
      const lic = await findLicense(ctx, String(args.license_key));
      await suspendLicense(lic.id, String(args.motivo ?? 'Suspendida desde el asistente'));
      return { licencia: lic.license_key, estado: 'suspendida' };
    },
  },

  reactivar_licencia: {
    async summary(args) {
      return `Reactivar la licencia ${args.license_key}`;
    },
    async run(args, ctx) {
      const lic = await findLicense(ctx, String(args.license_key));
      await reactivateLicense(lic.id, args.motivo ? String(args.motivo) : undefined);
      return { licencia: lic.license_key, estado: 'activa' };
    },
  },

  revocar_licencia: {
    async summary(args) {
      return `REVOCAR la licencia ${args.license_key} — motivo: ${args.motivo ?? 'sin motivo'}`;
    },
    async run(args, ctx) {
      const lic = await findLicense(ctx, String(args.license_key));
      await revokeLicense(lic.id, String(args.motivo ?? 'Revocada desde el asistente'));
      return { licencia: lic.license_key, estado: 'revocada' };
    },
  },

  ganar_cotizacion: {
    async summary(args) {
      return `Marcar la cotización ${args.quote_number} como GANADA`;
    },
    async run(args, ctx) {
      const q = await findQuote(ctx, String(args.quote_number));
      await winQuote(q.id, args.motivo ? String(args.motivo) : undefined);
      return { cotizacion: q.quote_number, estado: 'ganada' };
    },
  },

  perder_cotizacion: {
    async summary(args) {
      return `Marcar la cotización ${args.quote_number} como PERDIDA — motivo: ${args.motivo ?? 'sin motivo'}`;
    },
    async run(args, ctx) {
      const q = await findQuote(ctx, String(args.quote_number));
      await loseQuote(q.id, String(args.motivo ?? 'Perdida desde el asistente'));
      return { cotizacion: q.quote_number, estado: 'perdida' };
    },
  },

  // ---- Catálogo de descargas (solo admin, requiere TOTP) ----
  cambiar_visibilidad_app_descarga: {
    async summary(args, ctx) {
      const app = await findDownloadApp(ctx, String(args.app ?? args.aplicacion ?? ''));
      return `Cambiar visibilidad de "${app.name}" a ${String(args.visibilidad ?? '?')} en el catálogo público de descargas`;
    },
    async run(args, ctx) {
      requireAdminAi(ctx);
      const app = await findDownloadApp(ctx, String(args.app ?? args.aplicacion ?? ''));
      const vis = String(args.visibilidad ?? '').trim();
      if (!['draft', 'published', 'archived'].includes(vis)) {
        throw new Error('visibilidad debe ser draft, published o archived');
      }
      const { error } = await ctx.supabase
        .from('download_apps')
        .update({ visibility: vis })
        .eq('id', app.id);
      if (error) throw new Error(error.message);
      return { ok: true, app: app.name, visibilidad: vis };
    },
  },

  // Pseudo-acción: la ruta la convierte en desbloqueo TOTP por chat
  // (15 minutos). No la invoca la IA directamente como acción normal.
  ver_datos_sensibles: {
    async summary() {
      return 'Verificar tu código TOTP para ver claves de licencia y datos completos (15 minutos en esta conversación)';
    },
    async run() {
      return { ok: true, mensaje: 'Datos sensibles desbloqueados por 15 minutos en esta conversación.' };
    },
  },
};

// ---------------------------------------------------------------
// DECLARACIONES para Gemini function calling
// ---------------------------------------------------------------

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: 'OBJECT',
  properties,
  required,
});
const str = (description: string) => ({ type: 'STRING', description });
const num = (description: string) => ({ type: 'NUMBER', description });

export const TOOL_DECLARATIONS = [
  // ---- Lectura ----
  {
    name: 'resumen_general',
    description: 'Resumen global del panel: clientes activos (con al menos una licencia vigente), total de clientes registrados, licencias por estado, cotizaciones por estado y ganadas, dispositivos por conexión.',
    parameters: obj({}),
  },
  {
    name: 'buscar_cliente',
    description: 'Busca clientes por RIF, nombre o razón social.',
    parameters: obj({ q: str('Término de búsqueda'), limite: num('Máximo de resultados (default 10)') }, ['q']),
  },
  {
    name: 'listar_licencias',
    description: 'Lista licencias recientes con estado efectivo, cliente, vencimiento, días restantes, monto y estado de pago. Filtra por estado o texto.',
    parameters: obj({
      estado: str('Estado efectivo: active, expiring_soon, expired, suspended, revoked, pending_payment, pending'),
      buscar: str('Texto: clave, nombre o RIF del cliente'),
      limite: num('Máximo (default 10, máx 50)'),
    }),
  },
  {
    name: 'alertas_cobranza',
    description: 'Licencias con pago pendiente/vencido o por vencer/vencidas, ordenadas por fecha.',
    parameters: obj({}),
  },
  {
    name: 'cotizaciones_resumen',
    description: 'Lista cotizaciones recientes con estado efectivo, cliente/prospecto, total y días de validez. Filtra por estado.',
    parameters: obj({
      estado: str('Estado efectivo: draft, sent, expiring_soon, expired, won, lost'),
      limite: num('Máximo (default 15)'),
    }),
  },
  {
    name: 'dispositivos_resumen',
    description: 'Dispositivos licenciados con estado de conexión (online/offline/inactive), última señal, producto y cliente. Filtra por estado o texto.',
    parameters: obj({
      estado: str('Conexión: online, offline o inactive'),
      buscar: str('Texto: cliente, producto o nombre del dispositivo'),
      limite: num('Máximo (default 30, máx 50)'),
    }),
  },
  {
    name: 'ventas_resumen',
    description: 'Ventas de licencias agrupadas por mes y moneda para los últimos N meses.',
    parameters: obj({ meses: num('Meses hacia atrás (default 12, máx 36)') }),
  },
  {
    name: 'listar_productos',
    description: 'Catálogo de productos/licenciables con licencias emitidas y dispositivos activos por producto.',
    parameters: obj({}),
  },
  {
    name: 'detalle_cliente',
    description: 'Ficha completa de un cliente: datos de contacto, licencias (estado, vencimiento, pago) y dispositivos activos.',
    parameters: obj({ cliente: str('RIF o nombre del cliente') }, ['cliente']),
  },
  {
    name: 'detalle_licencia',
    description: 'Detalle completo de una licencia: estado, fechas, pago, dispositivos ligados e historial de eventos. Acepta clave completa o enmascarada.',
    parameters: obj({ licencia: str('Clave VLVT-... (completa o enmascarada)') }, ['licencia']),
  },
  {
    name: 'resumen_cobranza',
    description: 'Cuentas por cobrar: totales por moneda, aging (corriente, 1-30, 31-60, 61-90, +90 días) y las deudas más antiguas.',
    parameters: obj({}),
  },
  {
    name: 'top_productos',
    description: 'Productos con más licencias emitidas, cuántas vigentes y facturación por moneda.',
    parameters: obj({ limite: num('Máximo (default 10)') }),
  },
  {
    name: 'listar_api_keys',
    description: 'Lista las API keys de validación (nombre, prefijo, scopes, último uso). Solo administradores.',
    parameters: obj({}),
  },
  {
    name: 'listar_operadores',
    description: 'Lista los operadores del panel con rol, cargo y estado.',
    parameters: obj({}),
  },
  // ---- Acciones seguras ----
  {
    name: 'registrar_cliente',
    description: 'Crea un cliente nuevo en la cartera (RIF, nombre comercial y datos de contacto).',
    parameters: obj({
      rif: str('RIF, ej. J-12345678-9'),
      name: str('Nombre comercial'),
      legal_name: str('Razón social'),
      email: str('Email'),
      phone: str('Teléfono'),
      address: str('Dirección fiscal'),
      notes: str('Notas'),
    }, ['rif', 'name']),
  },
  {
    name: 'crear_cotizacion',
    description: 'Crea una cotización en borrador con líneas de artículos/servicios. El cliente puede ser registrado (client_rif) o prospecto libre.',
    parameters: obj({
      client_rif: str('RIF o nombre de cliente registrado'),
      prospect_name: str('Nombre del prospecto si no es cliente'),
      validity_days: num('Días de validez (default 15)'),
      currency: str('USD, VES o EUR'),
      tax_rate: num('IVA % (default 16)'),
      notes: str('Condiciones/notas para el cliente (van al PDF)'),
      internal_notes: str('Notas internas (no van al PDF)'),
      items: {
        type: 'ARRAY',
        description: 'Líneas de la cotización',
        items: obj({
          product_name: str('Nombre del producto del catálogo (opcional)'),
          description: str('Descripción del artículo/servicio'),
          quantity: num('Cantidad'),
          unit_price: num('Precio unitario'),
        }, ['description', 'quantity', 'unit_price']),
      },
    }, ['items']),
  },
  {
    name: 'registrar_pago',
    description: 'Registra un pago sobre una licencia (marca payment_status=paid).',
    parameters: obj({
      license_key: str('Clave VLVT-... de la licencia'),
      amount: num('Monto pagado'),
      payment_ref: str('Referencia de pago'),
      notes: str('Notas'),
    }, ['license_key']),
  },
  {
    name: 'enviar_cotizacion',
    description: 'Marca una cotización en borrador como enviada al cliente.',
    parameters: obj({ quote_number: str('Número COT-XXXX') }, ['quote_number']),
  },
  // ---- Workspace (chats, cuadernos, notas) ----
  {
    name: 'workspace_resumen',
    description: 'Resumen del espacio colaborativo del operador: cuántos chats, cuadernos y notas tiene visibles.',
    parameters: obj({}),
  },
  {
    name: 'listar_chats',
    description: 'Lista las conversaciones de chat del operador (directas y grupales) con su último mensaje.',
    parameters: obj({}),
  },
  {
    name: 'leer_chat',
    description: 'Lee los últimos mensajes de una conversación (por nombre de chat o participante).',
    parameters: obj({
      chat: str('Nombre del chat o nombre de un participante'),
      limite: num('Mensajes a leer (default 20, máx 50)'),
    }, ['chat']),
  },
  {
    name: 'listar_notas',
    description: 'Lista notas a las que el operador tiene acceso (propias o compartidas), con título, dueño y fecha.',
    parameters: obj({
      buscar: str('Texto a buscar en el título'),
      limite: num('Máximo (default 15)'),
    }),
  },
  {
    name: 'leer_nota',
    description: 'Lee el contenido completo de una nota y sus comentarios, por título.',
    parameters: obj({ nota: str('Título o fragmento del título de la nota') }, ['nota']),
  },
  {
    name: 'listar_cuadernos',
    description: 'Lista los cuadernos (colecciones de notas) visibles para el operador.',
    parameters: obj({}),
  },
  {
    name: 'enviar_mensaje_chat',
    description: 'Envía un mensaje a una conversación existente del operador (chat directo o grupal).',
    parameters: obj({
      chat: str('Nombre del chat o participante'),
      mensaje: str('Texto del mensaje'),
    }, ['chat', 'mensaje']),
  },
  {
    name: 'crear_nota',
    description: 'Crea una nota nueva (del operador). Opcionalmente dentro de un cuaderno donde tenga permiso de edición.',
    parameters: obj({
      titulo: str('Título de la nota'),
      contenido: str('Contenido de la nota'),
      cuaderno: str('Nombre del cuaderno destino (opcional)'),
    }, ['titulo']),
  },
  {
    name: 'comentar_nota',
    description: 'Agrega un comentario de retroalimentación a una nota existente.',
    parameters: obj({
      nota: str('Título o fragmento de la nota'),
      comentario: str('Texto del comentario'),
    }, ['nota', 'comentario']),
  },
  {
    name: 'crear_cuaderno',
    description: 'Crea un cuaderno nuevo (colección de notas) del operador.',
    parameters: obj({
      titulo: str('Título del cuaderno'),
      descripcion: str('Descripción (opcional)'),
    }, ['titulo']),
  },
  {
    name: 'guardar_memoria',
    description: 'Guarda en memoria un dato duradero del operador para futuras conversaciones: preferencias, contexto recurrente, alias de clientes, decisiones. Usar cuando el usuario comparta algo que quieras recordar ("recuérdame que…", preferencias, datos de trabajo frecuentes).',
    parameters: obj({
      clave: str('Clave corta del recuerdo, ej. "prefiere_respuestas" o "socio"'),
      valor: str('Lo que debes recordar'),
    }, ['clave', 'valor']),
  },
  // ---- Catálogo de descargas (solo administradores) ----
  {
    name: 'catalogo_descargas',
    description: 'SOLO ADMIN: árbol completo del catálogo público de descargas: suites → apps → builds por plataforma (versión, formato, canal, archivo, tamaño, notas, activa/por defecto, visibilidad). Filtra por nombre de app.',
    parameters: obj({ app: str('Nombre o slug de app para filtrar (opcional)') }),
  },
  {
    name: 'crear_suite_descargas',
    description: 'SOLO ADMIN: crea una suite/ecosistema nuevo para agrupar apps de descargas (ej. VELVET, Gravity Labs, Utilidad).',
    parameters: obj({
      nombre: str('Nombre de la suite'),
      tagline: str('Subtítulo breve (opcional)'),
      orden: num('Orden de aparición (opcional)'),
    }, ['nombre']),
  },
  {
    name: 'crear_app_descarga',
    description: 'SOLO ADMIN: crea una app nueva en el catálogo de descargas. Siempre queda en borrador; para publicarla usa cambiar_visibilidad_app_descarga.',
    parameters: obj({
      nombre: str('Nombre de la app'),
      suite: str('Nombre de la suite/ecosistema (ej. VELVET)'),
      tagline: str('Descripción corta de 1 línea'),
      categoria: str('Categoría: app, tool, game, otra (default app)'),
      estado: str('Estado visible: available, coming_soon o beta'),
      icono: str('URL del ícono cuadrado (opcional)'),
      logo: str('URL del logo (opcional)'),
      orden: num('Orden de aparición (opcional)'),
    }, ['nombre']),
  },
  {
    name: 'actualizar_app_descarga',
    description: 'SOLO ADMIN: actualiza campos de una app del catálogo (nombre, tagline, categoría, estado, ícono, logo, orden). No cambia la visibilidad.',
    parameters: obj({
      app: str('Nombre o slug de la app'),
      nombre: str('Nuevo nombre'),
      tagline: str('Nueva descripción corta'),
      categoria: str('Nueva categoría'),
      estado: str('Nuevo estado: available, coming_soon, beta'),
      icono: str('Nueva URL de ícono'),
      logo: str('Nueva URL de logo'),
      orden: num('Nuevo orden'),
    }, ['app']),
  },
  {
    name: 'guardar_release_descarga',
    description: 'SOLO ADMIN: crea o actualiza un build/versión de una app para una plataforma (windows, android, macos, linux, ios, web). Si la versión ya existe la actualiza. por_defecto=true la marca como descarga principal de esa plataforma.',
    parameters: obj({
      app: str('Nombre o slug de la app'),
      plataforma: str('windows, android, macos, linux, ios o web'),
      version: str('Versión semántica, ej. 1.0.0'),
      etiqueta: str('Etiqueta visible, ej. "APK · v1.0.0"'),
      formato: str('Formato: EXE, MSI, APK, AAB, AppImage, URL, etc.'),
      canal: str('Canal: "Descarga directa" o "Tienda"'),
      archivo: str('URL del archivo instalador (subida desde el panel; la IA no sube binarios)'),
      tamano_bytes: num('Tamaño en bytes'),
      sha256: str('Hash SHA-256'),
      notas: str('Notas/changelog de la versión'),
      requisitos: str('Requisitos del sistema'),
      red: str('Tipo de red requerida'),
      hardware: str('Hardware requerido'),
      boton: str('Texto del botón de descarga'),
      activa: { type: 'BOOLEAN', description: 'Si el build está activo en el modal público' },
      por_defecto: { type: 'BOOLEAN', description: 'Si es la versión por defecto de esa plataforma' },
      orden: num('Orden'),
    }, ['app', 'plataforma', 'version']),
  },
  {
    name: 'eliminar_release_descarga',
    description: 'SOLO ADMIN: elimina una versión/build del catálogo de descargas.',
    parameters: obj({
      app: str('Nombre o slug de la app'),
      plataforma: str('Plataforma'),
      version: str('Versión a eliminar (opcional: si se omite borra la más reciente)'),
    }, ['app', 'plataforma']),
  },
  {
    name: 'cambiar_visibilidad_app_descarga',
    description: 'CRÍTICA, SOLO ADMIN: cambia la visibilidad pública de una app de descargas (draft=borrador oculto, published=visible en el modal, archived=archivada). Requiere confirmación TOTP.',
    parameters: obj({
      app: str('Nombre o slug de la app'),
      visibilidad: str('draft, published o archived'),
    }, ['app', 'visibilidad']),
  },
  // ---- Debug (solo administradores) ----
  {
    name: 'logs_debug',
    description: 'SOLO ADMIN: consulta el registro de depuración del sistema (debug_logs): eventos de subidas, blob-upload, asistente, catálogo y errores. Filtra por fuente, nivel o texto.',
    parameters: obj({
      fuente: str('Filtrar por fuente: cliente:uploads, blob-upload, asistente, descargas, debug-log'),
      nivel: str('Filtrar por nivel: debug, info, warn, error'),
      buscar: str('Texto a buscar en mensaje/meta'),
      limite: num('Máximo de eventos (default 30, máx 50)'),
    }),
  },
  {
    name: 'correr_test_debug',
    description: 'SOLO ADMIN: ejecuta una prueba de integración del panel de debug y devuelve ok/fallo con detalle y milisegundos. Módulos: supabase_ping, descargas_catalog, debug_logs_table, auth_session, vercel_blob, entrophy_models, entrophy_ping.',
    parameters: obj({
      modulo: str('ID del módulo de prueba'),
    }, ['modulo']),
  },
  // ---- Acciones críticas (requieren confirmación TOTP) ----
  {
    name: 'emitir_licencia',
    description: 'CRÍTICA: emite una licencia nueva. Si la pides, el sistema pedirá confirmación con código TOTP al usuario. Para admin queda activa; para analista queda pendiente de aprobación.',
    parameters: obj({
      client_rif: str('RIF o nombre de cliente registrado'),
      new_client_name: str('Nombre si el cliente no existe'),
      new_client_rif: str('RIF del cliente nuevo'),
      new_client_email: str('Email del cliente nuevo'),
      new_client_phone: str('Teléfono del cliente nuevo'),
      product_name: str('Nombre del software/producto del catálogo'),
      duration_days: num('Duración en días'),
      max_devices: num('Dispositivos simultáneos (default 1)'),
      payment_condition: str('cash o credit'),
      credit_days: num('Plazo de crédito en días (si credit)'),
      amount: num('Monto'),
      currency: str('USD/VES/EUR'),
      payment_ref: str('Referencia de pago'),
      notes: str('Notas'),
    }, ['duration_days']),
  },
  {
    name: 'aprobar_licencia',
    description: 'CRÍTICA: aprueba y emite una licencia pendiente de aprobación. Requiere confirmación TOTP.',
    parameters: obj({ license_key: str('Clave VLVT-...') }, ['license_key']),
  },
  {
    name: 'rechazar_licencia',
    description: 'CRÍTICA: rechaza una licencia pendiente. Requiere confirmación TOTP.',
    parameters: obj({ license_key: str('Clave VLVT-...'), motivo: str('Motivo del rechazo') }, ['license_key']),
  },
  {
    name: 'renovar_licencia',
    description: 'CRÍTICA: renueva una licencia creando una nueva con nueva clave. Requiere confirmación TOTP.',
    parameters: obj({
      license_key: str('Clave VLVT-... a renovar'),
      duration_days: num('Duración de la renovación en días'),
      payment_condition: str('cash o credit'),
      amount: num('Monto'),
      payment_ref: str('Referencia'),
      notes: str('Notas'),
    }, ['license_key', 'duration_days']),
  },
  {
    name: 'extender_licencia',
    description: 'CRÍTICA: extiende la vigencia de una licencia sumando días a su vencimiento. Requiere confirmación TOTP.',
    parameters: obj({
      license_key: str('Clave VLVT-...'),
      dias: num('Días adicionales'),
      motivo: str('Motivo'),
    }, ['license_key', 'dias']),
  },
  {
    name: 'suspender_licencia',
    description: 'CRÍTICA: suspende una licencia activa. Requiere confirmación TOTP.',
    parameters: obj({ license_key: str('Clave VLVT-...'), motivo: str('Motivo') }, ['license_key']),
  },
  {
    name: 'reactivar_licencia',
    description: 'CRÍTICA: reactiva una licencia suspendida o revocada (la misma clave vuelve a funcionar). Requiere confirmación TOTP.',
    parameters: obj({ license_key: str('Clave VLVT-...'), motivo: str('Motivo') }, ['license_key']),
  },
  {
    name: 'revocar_licencia',
    description: 'CRÍTICA: revoca una licencia (queda muerta; puede reactivarse o renovarse después). Requiere confirmación TOTP.',
    parameters: obj({ license_key: str('Clave VLVT-...'), motivo: str('Motivo — obligatorio') }, ['license_key', 'motivo']),
  },
  {
    name: 'ganar_cotizacion',
    description: 'CRÍTICA: marca una cotización como ganada/cerrada. Requiere confirmación TOTP.',
    parameters: obj({ quote_number: str('Número COT-XXXX'), motivo: str('Motivo/nota de cierre') }, ['quote_number']),
  },
  {
    name: 'perder_cotizacion',
    description: 'CRÍTICA: marca una cotización como perdida. Requiere confirmación TOTP.',
    parameters: obj({ quote_number: str('Número COT-XXXX'), motivo: str('Motivo de la pérdida') }, ['quote_number', 'motivo']),
  },
];

export const ALL_TOOL_NAMES = new Set([
  ...Object.keys(READ_TOOLS),
  ...Object.keys(SAFE_ACTIONS),
  ...Object.keys(CRITICAL_ACTIONS),
]);

// Herramientas del catálogo de descargas: solo se ofrecen a operadores admin.
export const ADMIN_ONLY_TOOL_NAMES = new Set([
  'catalogo_descargas',
  'crear_suite_descargas',
  'crear_app_descarga',
  'actualizar_app_descarga',
  'guardar_release_descarga',
  'eliminar_release_descarga',
  'cambiar_visibilidad_app_descarga',
  'logs_debug',
  'correr_test_debug',
]);

export { READ_TOOLS, SAFE_ACTIONS };
