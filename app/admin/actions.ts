'use server';

import { createHash, randomInt } from 'crypto';
import { createClient } from '@/app/lib/supabase/server';
import { getSupabaseEnv, getSupabaseServiceKey } from '@/app/lib/supabase/env';
import { createClient as createServiceClient } from '@supabase/supabase-js';
import { revalidatePath } from 'next/cache';
import type {
  Client,
  License,
  LicenseDevice,
  LicenseEvent,
  Operator,
  OperatorRole,
  PaymentCondition,
  Quote,
  QuoteEvent,
  QuoteItem,
} from './lib';

// ---------------------------------------------------------------
// Contexto del operador autenticado
// ---------------------------------------------------------------

export async function requireOperator() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error('No autenticado');

  const { data: operator, error } = await supabase
    .from('operators')
    .select('*')
    .eq('id', user.id)
    .single();
  if (error || !operator?.active) throw new Error('Operador inactivo o no registrado');
  return { supabase, user, operator: operator as Operator };
}

export async function requireAdmin() {
  const ctx = await requireOperator();
  if (ctx.operator.role !== 'admin') throw new Error('Se requiere rol de administrador');
  return ctx;
}

// Exige sesión con segundo factor verificado (AAL2) para acciones críticas.
async function requireAal2(supabase: Awaited<ReturnType<typeof createClient>>) {
  const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (error) throw new Error('No se pudo verificar el nivel de seguridad de la sesión');
  if (data?.currentLevel !== 'aal2') {
    throw new Error(
      'Se requiere verificación TOTP (Authenticator). Completa el desafío de segundo factor e inténtalo de nuevo.',
    );
  }
  return true;
}

async function logEvent(
  supabase: Awaited<ReturnType<typeof createClient>>,
  event: {
    license_id?: string | null;
    client_id?: string | null;
    action:
      | 'issued'
      | 'renewed'
      | 'extended'
      | 'suspended'
      | 'reactivated'
      | 'revoked'
      | 'payment_registered'
      | 'edited'
      | 'client_created'
      | 'operator_created'
      | 'api_key_created'
      | 'api_key_revoked'
      | 'submitted'
      | 'approved'
      | 'rejected'
      | 'device_activated'
      | 'device_deactivated'
      | 'archived'
      | 'unarchived';
    payload?: Record<string, unknown>;
    totp?: boolean;
    operatorId?: string;
  },
) {
  const { error } = await supabase.from('license_events').insert({
    license_id: event.license_id ?? null,
    client_id: event.client_id ?? null,
    operator_id: event.operatorId ?? null,
    action: event.action,
    payload: event.payload ?? {},
    totp_verified: event.totp ?? false,
  });
  if (error) console.error('license_events insert failed', error);
}

function generateLicenseKey() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sin 0/O/1/I ambiguos
  const seg = () =>
    Array.from({ length: 4 }, () => alphabet[randomInt(alphabet.length)]).join('');
  return `VLVT-${seg()}-${seg()}-${seg()}`;
}

function sha256(text: string) {
  return createHash('sha256').update(text).digest('hex');
}

// ---------------------------------------------------------------
// CLIENTES
// ---------------------------------------------------------------

export interface ClientInput {
  rif: string;
  name: string;
  legal_name?: string;
  phone?: string;
  email?: string;
  address?: string;
  fiscal_data?: Record<string, unknown>;
  notes?: string;
}

export async function createClientRecord(input: ClientInput) {
  const { supabase, operator } = await requireOperator();
  const { data, error } = await supabase
    .from('clients')
    .insert({ ...input, created_by: operator.id })
    .select()
    .single();
  if (error) throw new Error(error.message);
  await logEvent(supabase, {
    client_id: data.id,
    action: 'client_created',
    payload: { rif: data.rif, name: data.name },
    operatorId: operator.id,
  });
  revalidatePath('/admin/clientes');
  return data as Client;
}

export async function updateClient(id: string, input: Partial<ClientInput> & { active?: boolean }) {
  const { supabase } = await requireOperator();
  const { data, error } = await supabase
    .from('clients')
    .update({ ...input, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select()
    .single();
  if (error) throw new Error(error.message);
  revalidatePath('/admin/clientes');
  revalidatePath(`/admin/clientes/${id}`);
  return data as Client;
}

// ---------------------------------------------------------------
// LICENCIAS
// ---------------------------------------------------------------

export interface IssueLicenseInput {
  client_id?: string;
  new_client?: ClientInput;
  product_id?: string;
  duration_days: number;
  max_devices?: number;
  payment_condition: PaymentCondition;
  amount?: number;
  currency?: string;
  credit_days?: number; // para condición crédito: plazo en días
  payment_ref?: string;
  attachment_path?: string;
  max_consultants?: number | null;
  max_assets?: number | null;
  notes?: string;
}

async function resolveClientId(
  supabase: Awaited<ReturnType<typeof createClient>>,
  operatorId: string,
  input: IssueLicenseInput,
): Promise<string> {
  if (input.client_id) return input.client_id;
  if (!input.new_client) throw new Error('Selecciona o crea un cliente');
  const { data, error } = await supabase
    .from('clients')
    .insert({ ...input.new_client, created_by: operatorId })
    .select('id')
    .single();
  if (error) throw new Error(`Cliente: ${error.message}`);
  await logEvent(supabase, {
    client_id: data.id,
    action: 'client_created',
    payload: { rif: input.new_client.rif, name: input.new_client.name, via: 'issue_license' },
    operatorId,
  });
  return data.id;
}

export async function issueLicense(input: IssueLicenseInput) {
  const { supabase, operator } = await requireOperator();
  const isAdmin = operator.role === 'admin';
  // Los analistas envían a aprobación; el admin emite y firma directamente (AAL2).
  const aal2 = isAdmin ? await requireAal2(supabase) : false;

  if (!input.duration_days || input.duration_days <= 0) {
    throw new Error('La duración debe ser mayor a 0 días');
  }
  if (input.payment_condition === 'credit' && (!input.credit_days || input.credit_days <= 0)) {
    throw new Error('La condición de crédito requiere un plazo válido');
  }

  const clientId = await resolveClientId(supabase, operator.id, input);

  // Producto (software) de la licencia; default: VELVET Prices
  let productId = input.product_id ?? null;
  let productName = 'VELVET Prices';
  if (productId) {
    const { data: prod } = await supabase.from('products').select('id, name, active').eq('id', productId).single();
    if (!prod) throw new Error('Producto no encontrado');
    if (!prod.active) throw new Error('El producto está inactivo');
    productName = prod.name;
  } else {
    const { data: prod } = await supabase.from('products').select('id, name').eq('code', 'velvet-prices').maybeSingle();
    productId = prod?.id ?? null;
    if (prod) productName = prod.name;
  }
  const maxDevices = Math.max(1, input.max_devices ?? 1);

  const now = new Date();
  const expiresAt = new Date(now.getTime() + input.duration_days * 86_400_000);
  const paymentDueAt =
    input.payment_condition === 'credit'
      ? new Date(now.getTime() + (input.credit_days ?? 0) * 86_400_000)
      : null;

  const { data, error } = await supabase
    .from('licenses')
    .insert({
      license_key: generateLicenseKey(),
      client_id: clientId,
      product: productName,
      product_id: productId,
      max_devices: maxDevices,
      duration_days: input.duration_days,
      starts_at: now.toISOString(),
      expires_at: expiresAt.toISOString(),
      payment_condition: input.payment_condition,
      payment_status: input.payment_condition === 'cash' ? 'paid' : 'pending',
      amount: input.amount ?? null,
      currency: input.currency ?? 'USD',
      payment_due_at: paymentDueAt?.toISOString() ?? null,
      payment_ref: input.payment_ref ?? null,
      attachment_path: input.attachment_path ?? null,
      max_consultants: input.max_consultants ?? null,
      max_assets: input.max_assets ?? null,
      notes: input.notes ?? null,
      status: isAdmin ? 'active' : 'pending',
      created_by: operator.id,
      approved_by: isAdmin ? operator.id : null,
    })
    .select()
    .single();
  if (error) throw new Error(error.message);

  await logEvent(supabase, {
    license_id: data.id,
    client_id: clientId,
    action: isAdmin ? 'issued' : 'submitted',
    payload: {
      license_key: data.license_key,
      duration_days: input.duration_days,
      payment_condition: input.payment_condition,
      payment_status: data.payment_status,
      expires_at: data.expires_at,
      amount: input.amount ?? null,
      currency: input.currency ?? 'USD',
      submitted_by_role: operator.role,
    },
    totp: aal2,
    operatorId: operator.id,
  });

  revalidatePath('/admin/licencias');
  revalidatePath('/admin');
  return { ...data, pendingApproval: !isAdmin } as License & { pendingApproval: boolean };
}

// Aprueba una licencia pendiente (solo admin, exige AAL2).
export async function approveLicense(licenseId: string) {
  const { supabase, operator } = await requireAdmin();
  const aal2 = await requireAal2(supabase);

  const { data: old } = await supabase.from('licenses').select('*').eq('id', licenseId).single();
  if (!old) throw new Error('Licencia no encontrada');
  if (old.status !== 'pending') throw new Error('Solo se pueden aprobar licencias pendientes');

  const { data, error } = await supabase
    .from('licenses')
    .update({
      status: 'active',
      approved_by: operator.id,
      updated_at: new Date().toISOString(),
    })
    .eq('id', licenseId)
    .select()
    .single();
  if (error) throw new Error(error.message);

  await logEvent(supabase, {
    license_id: licenseId,
    client_id: old.client_id,
    action: 'approved',
    payload: { license_key: old.license_key, approved_from: 'pending' },
    totp: aal2,
    operatorId: operator.id,
  });
  revalidatePath(`/admin/licencias/${licenseId}`);
  revalidatePath('/admin/licencias');
  revalidatePath('/admin');
  return data as License;
}

// Rechaza una solicitud pendiente: queda revocada con motivo.
export async function rejectLicense(licenseId: string, reason: string) {
  const { supabase, operator } = await requireAdmin();
  const aal2 = await requireAal2(supabase);
  if (!reason?.trim()) throw new Error('El rechazo requiere un motivo');

  const { data: old } = await supabase.from('licenses').select('*').eq('id', licenseId).single();
  if (!old) throw new Error('Licencia no encontrada');
  if (old.status !== 'pending') throw new Error('Solo se pueden rechazar licencias pendientes');

  const { error } = await supabase
    .from('licenses')
    .update({
      status: 'revoked',
      revoked_by: operator.id,
      revoke_reason: `Solicitud rechazada: ${reason}`,
      updated_at: new Date().toISOString(),
    })
    .eq('id', licenseId);
  if (error) throw new Error(error.message);

  await logEvent(supabase, {
    license_id: licenseId,
    client_id: old.client_id,
    action: 'rejected',
    payload: { license_key: old.license_key, reason },
    totp: aal2,
    operatorId: operator.id,
  });
  revalidatePath(`/admin/licencias/${licenseId}`);
  revalidatePath('/admin/licencias');
}

export async function renewLicense(
  licenseId: string,
  input: { duration_days: number; payment_condition?: PaymentCondition; credit_days?: number; amount?: number; payment_ref?: string; notes?: string },
) {
  const { supabase, operator } = await requireAdmin();
  const aal2 = await requireAal2(supabase);

  const { data: old, error: oldErr } = await supabase
    .from('licenses')
    .select('*')
    .eq('id', licenseId)
    .single();
  if (oldErr || !old) throw new Error('Licencia no encontrada');
  if (!input.duration_days || input.duration_days <= 0) {
    throw new Error('La duración debe ser mayor a 0 días');
  }

  // La renovación arranca desde el fin de la vigencia actual si sigue activa;
  // si ya venció, desde ahora.
  const { data: settings } = await supabase
    .from('settings')
    .select('value')
    .eq('key', 'renewal_extends_from_now')
    .maybeSingle();
  const fromNow = settings?.value === true || settings?.value === 'true';

  const base = fromNow || new Date(old.expires_at) < new Date() ? new Date() : new Date(old.expires_at);
  const expiresAt = new Date(base.getTime() + input.duration_days * 86_400_000);
  const paymentCondition = input.payment_condition ?? old.payment_condition;
  const now = new Date();

  const { data, error } = await supabase
    .from('licenses')
    .insert({
      license_key: generateLicenseKey(),
      client_id: old.client_id,
      product: old.product,
      product_id: old.product_id ?? null,
      max_devices: old.max_devices ?? 1,
      duration_days: input.duration_days,
      starts_at: base.toISOString(),
      expires_at: expiresAt.toISOString(),
      payment_condition: paymentCondition,
      payment_status: paymentCondition === 'cash' ? 'paid' : 'pending',
      amount: input.amount ?? old.amount,
      currency: old.currency,
      payment_due_at:
        paymentCondition === 'credit'
          ? new Date(now.getTime() + (input.credit_days ?? 30) * 86_400_000).toISOString()
          : null,
      payment_ref: input.payment_ref ?? null,
      max_consultants: old.max_consultants,
      max_assets: old.max_assets,
      notes: input.notes ?? `Renovación de ${old.license_key}`,
      renewed_from_id: old.id,
      created_by: operator.id,
      approved_by: operator.id,
    })
    .select()
    .single();
  if (error) throw new Error(error.message);

  // Si la licencia anterior aún estaba activa, se suspende para evitar duplicidad
  if (new Date(old.expires_at) > now && old.status === 'active') {
    await supabase.from('licenses').update({ status: 'suspended' }).eq('id', old.id);
  }

  await logEvent(supabase, {
    license_id: data.id,
    client_id: old.client_id,
    action: 'renewed',
    payload: {
      renewed_from: old.license_key,
      old_license_id: old.id,
      duration_days: input.duration_days,
      expires_at: data.expires_at,
    },
    totp: aal2,
    operatorId: operator.id,
  });
  await logEvent(supabase, {
    license_id: old.id,
    client_id: old.client_id,
    action: 'suspended',
    payload: { reason: 'replaced_by_renewal', new_license_id: data.id },
    operatorId: operator.id,
  });

  revalidatePath('/admin/licencias');
  revalidatePath(`/admin/licencias/${licenseId}`);
  revalidatePath(`/admin/licencias/${data.id}`);
  return data as License;
}

export async function extendLicense(licenseId: string, extraDays: number, reason?: string) {
  const { supabase, operator } = await requireAdmin();
  const aal2 = await requireAal2(supabase);
  if (!extraDays || extraDays <= 0) throw new Error('Días de extensión inválidos');

  const { data: old, error: oldErr } = await supabase
    .from('licenses')
    .select('*')
    .eq('id', licenseId)
    .single();
  if (oldErr || !old) throw new Error('Licencia no encontrada');
  if (old.status === 'revoked') throw new Error('No se puede extender una licencia revocada');

  const base = new Date(old.expires_at) > new Date() ? new Date(old.expires_at) : new Date();
  const newExpires = new Date(base.getTime() + extraDays * 86_400_000);

  const { data, error } = await supabase
    .from('licenses')
    .update({ expires_at: newExpires.toISOString(), updated_at: new Date().toISOString() })
    .eq('id', licenseId)
    .select()
    .single();
  if (error) throw new Error(error.message);

  await logEvent(supabase, {
    license_id: licenseId,
    client_id: old.client_id,
    action: 'extended',
    payload: { extra_days: extraDays, old_expires_at: old.expires_at, new_expires_at: data.expires_at, reason: reason ?? null },
    totp: aal2,
    operatorId: operator.id,
  });
  revalidatePath(`/admin/licencias/${licenseId}`);
  revalidatePath('/admin/licencias');
  return data as License;
}

export async function suspendLicense(licenseId: string, reason: string) {
  const { supabase, operator } = await requireAdmin();
  const { data: old } = await supabase.from('licenses').select('*').eq('id', licenseId).single();
  if (!old) throw new Error('Licencia no encontrada');

  const { error } = await supabase
    .from('licenses')
    .update({ status: 'suspended', updated_at: new Date().toISOString() })
    .eq('id', licenseId);
  if (error) throw new Error(error.message);

  await logEvent(supabase, {
    license_id: licenseId,
    client_id: old.client_id,
    action: 'suspended',
    payload: { reason },
    operatorId: operator.id,
  });
  revalidatePath(`/admin/licencias/${licenseId}`);
  revalidatePath('/admin/licencias');
}

export async function reactivateLicense(licenseId: string, reason?: string) {
  const { supabase, operator } = await requireAdmin();
  const aal2 = await requireAal2(supabase);
  const { data: old } = await supabase.from('licenses').select('*').eq('id', licenseId).single();
  if (!old) throw new Error('Licencia no encontrada');

  const { error } = await supabase
    .from('licenses')
    .update({
      status: 'active',
      revoked_by: null,
      revoke_reason: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', licenseId);
  if (error) throw new Error(error.message);

  await logEvent(supabase, {
    license_id: licenseId,
    client_id: old.client_id,
    action: 'reactivated',
    payload: { reason: reason ?? null, was_revoked: old.status === 'revoked' },
    totp: aal2,
    operatorId: operator.id,
  });
  revalidatePath(`/admin/licencias/${licenseId}`);
  revalidatePath('/admin/licencias');
}

export async function revokeLicense(licenseId: string, reason: string) {
  const { supabase, operator } = await requireAdmin();
  const aal2 = await requireAal2(supabase);
  if (!reason?.trim()) throw new Error('La revocación requiere un motivo');

  const { data: old } = await supabase.from('licenses').select('*').eq('id', licenseId).single();
  if (!old) throw new Error('Licencia no encontrada');

  const { error } = await supabase
    .from('licenses')
    .update({
      status: 'revoked',
      revoked_by: operator.id,
      revoke_reason: reason,
      updated_at: new Date().toISOString(),
    })
    .eq('id', licenseId);
  if (error) throw new Error(error.message);

  await logEvent(supabase, {
    license_id: licenseId,
    client_id: old.client_id,
    action: 'revoked',
    payload: { reason },
    totp: aal2,
    operatorId: operator.id,
  });
  revalidatePath(`/admin/licencias/${licenseId}`);
  revalidatePath('/admin/licencias');
}

// Archiva una licencia inactiva para que no estorbe en las listas
// operativas. Reversible (unarchiveLicense), solo admin, sin TOTP
// porque no cambia el estado legal de la licencia.
export async function archiveLicense(licenseId: string, reason: string) {
  const { supabase, operator } = await requireAdmin();
  const clean = reason?.trim();
  if (!clean) throw new Error('Indica el motivo del archivo');

  const { data: old } = await supabase.from('licenses').select('*').eq('id', licenseId).single();
  if (!old) throw new Error('Licencia no encontrada');
  if (old.archived_at) throw new Error('La licencia ya está archivada');

  const { error } = await supabase
    .from('licenses')
    .update({
      archived_at: new Date().toISOString(),
      archived_by: operator.id,
      archive_reason: clean,
      updated_at: new Date().toISOString(),
    })
    .eq('id', licenseId);
  if (error) throw new Error(error.message);

  await logEvent(supabase, {
    license_id: licenseId,
    client_id: old.client_id,
    action: 'archived',
    payload: { license_key: old.license_key, reason: clean },
    operatorId: operator.id,
  });
  revalidatePath(`/admin/licencias/${licenseId}`);
  revalidatePath('/admin/licencias');
}

export async function unarchiveLicense(licenseId: string) {
  const { supabase, operator } = await requireAdmin();
  const { data: old } = await supabase.from('licenses').select('*').eq('id', licenseId).single();
  if (!old) throw new Error('Licencia no encontrada');
  if (!old.archived_at) throw new Error('La licencia no está archivada');

  const { error } = await supabase
    .from('licenses')
    .update({
      archived_at: null,
      archived_by: null,
      archive_reason: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', licenseId);
  if (error) throw new Error(error.message);

  await logEvent(supabase, {
    license_id: licenseId,
    client_id: old.client_id,
    action: 'unarchived',
    payload: { license_key: old.license_key, was_reason: old.archive_reason },
    operatorId: operator.id,
  });
  revalidatePath(`/admin/licencias/${licenseId}`);
  revalidatePath('/admin/licencias');
}

export async function registerPayment(
  licenseId: string,
  input: { amount?: number; payment_ref?: string; attachment_path?: string; notes?: string },
) {
  const { supabase, operator } = await requireOperator();
  const { data: old } = await supabase.from('licenses').select('*').eq('id', licenseId).single();
  if (!old) throw new Error('Licencia no encontrada');

  const { error } = await supabase
    .from('licenses')
    .update({
      payment_status: 'paid',
      amount: input.amount ?? old.amount,
      payment_ref: input.payment_ref ?? old.payment_ref,
      attachment_path: input.attachment_path ?? old.attachment_path,
      notes: input.notes ?? old.notes,
      updated_at: new Date().toISOString(),
    })
    .eq('id', licenseId);
  if (error) throw new Error(error.message);

  await logEvent(supabase, {
    license_id: licenseId,
    client_id: old.client_id,
    action: 'payment_registered',
    payload: { amount: input.amount ?? null, payment_ref: input.payment_ref ?? null },
    operatorId: operator.id,
  });
  revalidatePath(`/admin/licencias/${licenseId}`);
  revalidatePath('/admin/cobranza');
  revalidatePath('/admin/licencias');
}

// Marca pagos vencidos (lo puede llamar cualquier operador desde cobranza)
export async function markOverduePayments() {
  const { supabase } = await requireOperator();
  const now = new Date().toISOString();
  const { error } = await supabase
    .from('licenses')
    .update({ payment_status: 'overdue', updated_at: now })
    .eq('payment_status', 'pending')
    .lt('payment_due_at', now);
  if (error) throw new Error(error.message);
  revalidatePath('/admin/cobranza');
}

// ---------------------------------------------------------------
// OPERADORES (solo admin)
// ---------------------------------------------------------------

export async function updateOperator(
  id: string,
  input: { full_name?: string; role?: OperatorRole; active?: boolean },
) {
  const { supabase, operator } = await requireAdmin();
  if (id === operator.id && input.active === false) {
    throw new Error('No puedes desactivar tu propia cuenta');
  }
  const { error } = await supabase.from('operators').update(input).eq('id', id);
  if (error) throw new Error(error.message);
  revalidatePath('/admin/operadores');
}

// Invita un operador por email usando el admin API de Supabase Auth.
export async function inviteOperator(email: string, fullName: string, role: OperatorRole = 'analyst') {
  await requireAdmin();
  const { url } = getSupabaseEnv();
  const service = createServiceClient(url, getSupabaseServiceKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data, error } = await service.auth.admin.inviteUserByEmail(email, {
    data: { full_name: fullName },
  });
  if (error) throw new Error(error.message);

  // El trigger on_auth_user_created crea la fila en operators;
  // aquí ajustamos nombre y rol.
  if (data.user) {
    await service
      .from('operators')
      .update({ full_name: fullName, role })
      .eq('id', data.user.id);
  }
  revalidatePath('/admin/operadores');
  return { id: data.user?.id };
}

// ---------------------------------------------------------------
// API KEYS (solo admin) — para la API de validación de VELVET
// ---------------------------------------------------------------

const API_KEY_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

function generateApiKey() {
  const prefix = 'vlv';
  const body = Array.from({ length: 40 }, () => API_KEY_ALPHABET[randomInt(API_KEY_ALPHABET.length)]).join('');
  return `${prefix}_${body}`;
}

export async function createApiKey(name: string) {
  const { supabase, operator } = await requireAdmin();
  const plaintext = generateApiKey();
  const prefix = plaintext.slice(0, 12);

  const { error } = await supabase.from('api_keys').insert({
    name,
    key_prefix: prefix,
    key_hash: sha256(plaintext),
    created_by: operator.id,
  });
  if (error) throw new Error(error.message);

  await logEvent(supabase, {
    action: 'api_key_created',
    payload: { name, key_prefix: prefix },
    operatorId: operator.id,
  });
  revalidatePath('/admin/api-keys');
  return { key: plaintext, prefix };
}

export async function revokeApiKey(id: string) {
  const { supabase, operator } = await requireAdmin();
  const { data: key } = await supabase.from('api_keys').select('name, key_prefix').eq('id', id).single();
  const { error } = await supabase.from('api_keys').update({ active: false }).eq('id', id);
  if (error) throw new Error(error.message);
  await logEvent(supabase, {
    action: 'api_key_revoked',
    payload: { name: key?.name, key_prefix: key?.key_prefix },
    operatorId: operator.id,
  });
  revalidatePath('/admin/api-keys');
}

// ---------------------------------------------------------------
// SETTINGS (solo admin)
// ---------------------------------------------------------------

export async function updateSetting(key: string, value: unknown) {
  await requireAdmin();
  const { error } = await (await createClient())
    .from('settings')
    .upsert({ key, value, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
}

// Perfil propio: firma digital y cargo (los usa el certificado PDF)
export async function updateMyProfile(input: { signature_path?: string | null; job_title?: string }) {
  const { supabase, operator } = await requireOperator();
  const { error } = await supabase
    .from('operators')
    .update({
      signature_path: input.signature_path ?? operator.signature_path ?? null,
      job_title: input.job_title?.trim() || operator.job_title || 'Analista de Licencias',
    })
    .eq('id', operator.id);
  if (error) throw new Error(error.message);
  revalidatePath('/admin/perfil');
}

// ---------------------------------------------------------------
// PRODUCTS (catálogo de softwares — solo admin escribe)
// ---------------------------------------------------------------

export interface ProductInput {
  code: string;
  name: string;
  description?: string;
  version?: string;
  active?: boolean;
}

export async function createProduct(input: ProductInput) {
  const { supabase } = await requireAdmin();
  const { data, error } = await supabase
    .from('products')
    .insert({
      code: input.code.trim().toLowerCase(),
      name: input.name.trim(),
      description: input.description?.trim() || null,
      version: input.version?.trim() || null,
      active: input.active ?? true,
    })
    .select()
    .single();
  if (error) throw new Error(error.message);
  revalidatePath('/admin/productos');
  return data;
}

export async function updateProduct(id: string, input: Partial<ProductInput>) {
  const { supabase } = await requireAdmin();
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (input.name !== undefined) patch.name = input.name.trim();
  if (input.description !== undefined) patch.description = input.description?.trim() || null;
  if (input.version !== undefined) patch.version = input.version?.trim() || null;
  if (input.active !== undefined) patch.active = input.active;
  const { error } = await supabase.from('products').update(patch).eq('id', id);
  if (error) throw new Error(error.message);
  revalidatePath('/admin/productos');
}

// ---------------------------------------------------------------
// LICENSE DEVICES (lectura operadores; desactivación manual: admin)
// ---------------------------------------------------------------

export async function getLicenseDevices(licenseId: string) {
  const { supabase } = await requireOperator();
  const { data } = await supabase
    .from('license_devices')
    .select('id, license_id, product_id, device_id, device_name, status, activated_at, last_seen_at, deactivated_at, deactivate_reason')
    .eq('license_id', licenseId)
    .order('activated_at', { ascending: false });
  return (data ?? []) as LicenseDevice[];
}

// Desactiva un dispositivo desde el panel (equivale a "liberar" la licencia
// en ese equipo). La vigencia de la licencia no cambia.
export async function deactivateLicenseDevice(licenseId: string, deviceRowId: string, reason?: string) {
  const { supabase, operator } = await requireAdmin();
  const { data: dev } = await supabase
    .from('license_devices')
    .select('id, device_id, device_name, status')
    .eq('id', deviceRowId)
    .eq('license_id', licenseId)
    .single();
  if (!dev) throw new Error('Dispositivo no encontrado');
  if (dev.status !== 'active') throw new Error('El dispositivo ya está inactivo');

  const now = new Date().toISOString();
  const { error } = await supabase
    .from('license_devices')
    .update({
      status: 'inactive',
      deactivated_at: now,
      deactivate_reason: reason?.trim() || 'Desactivado desde el panel',
      updated_at: now,
    })
    .eq('id', deviceRowId);
  if (error) throw new Error(error.message);

  await logEvent(supabase, {
    license_id: licenseId,
    action: 'device_deactivated',
    payload: { device_id: dev.device_id, device_name: dev.device_name, reason: reason ?? null, via: 'panel' },
    operatorId: operator.id,
  });
  revalidatePath(`/admin/licencias/${licenseId}`);
  revalidatePath('/admin/dispositivos');
}

// ---------------------------------------------------------------
// LECTURAS auxiliares usadas por las páginas
// ---------------------------------------------------------------

export async function getCurrentOperator() {
  const { supabase, user, operator } = await requireOperator();
  return { supabase, user, operator };
}

export async function getLicenseEvents(licenseId: string): Promise<LicenseEvent[]> {
  const { supabase } = await requireOperator();
  const { data } = await supabase
    .from('license_events')
    .select('*, operators(full_name, email)')
    .eq('license_id', licenseId)
    .order('created_at', { ascending: false });
  return (data ?? []).map((e: Record<string, unknown>) => ({
    ...(e as unknown as LicenseEvent),
    operator_name: (e.operators as { full_name?: string; email?: string } | null)?.full_name
      ?? (e.operators as { email?: string } | null)?.email
      ?? null,
  }));
}

// ---------------------------------------------------------------
// COTIZACIONES
// ---------------------------------------------------------------

export interface QuoteItemInput {
  product_id?: string | null;
  description: string;
  quantity: number;
  unit_price: number;
}

export interface QuoteInput {
  client_id?: string | null;
  prospect_name?: string;
  prospect_rif?: string;
  prospect_email?: string;
  prospect_phone?: string;
  validity_days: number;
  currency?: string;
  tax_rate?: number;
  notes?: string;
  internal_notes?: string;
  items: QuoteItemInput[];
}

function computeQuoteTotals(items: QuoteItemInput[], taxRate: number) {
  const subtotal = items.reduce((a, i) => a + i.quantity * i.unit_price, 0);
  const tax = (subtotal * taxRate) / 100;
  return {
    subtotal: Math.round(subtotal * 100) / 100,
    tax_amount: Math.round(tax * 100) / 100,
    total: Math.round((subtotal + tax) * 100) / 100,
  };
}

function validateQuoteInput(input: QuoteInput) {
  if (!input.validity_days || input.validity_days <= 0) {
    throw new Error('La validez debe ser mayor a 0 días');
  }
  if (!input.client_id && !input.prospect_name?.trim()) {
    throw new Error('Selecciona un cliente o escribe el nombre del prospecto');
  }
  const items = (input.items ?? []).filter(
    (i) => i.description?.trim() && i.quantity > 0 && i.unit_price >= 0,
  );
  if (items.length === 0) throw new Error('Agrega al menos una línea a la cotización');
  return items;
}

async function insertQuoteItems(
  supabase: Awaited<ReturnType<typeof createClient>>,
  quoteId: string,
  items: QuoteItemInput[],
) {
  const { error } = await supabase.from('quote_items').insert(
    items.map((i, idx) => ({
      quote_id: quoteId,
      product_id: i.product_id || null,
      description: i.description.trim(),
      quantity: i.quantity,
      unit_price: i.unit_price,
      sort_order: idx,
    })),
  );
  if (error) throw new Error(`Líneas de cotización: ${error.message}`);
}

export async function createQuote(input: QuoteInput) {
  const { supabase, operator } = await requireOperator();
  const items = validateQuoteInput(input);
  const taxRate = input.tax_rate ?? 16;
  const totals = computeQuoteTotals(items, taxRate);
  const now = new Date();

  const { data, error } = await supabase
    .from('quotes')
    .insert({
      client_id: input.client_id || null,
      prospect_name: input.prospect_name?.trim() || null,
      prospect_rif: input.prospect_rif?.trim() || null,
      prospect_email: input.prospect_email?.trim() || null,
      prospect_phone: input.prospect_phone?.trim() || null,
      validity_days: input.validity_days,
      currency: (input.currency ?? 'USD').toUpperCase(),
      tax_rate: taxRate,
      issued_at: now.toISOString(),
      valid_until: new Date(now.getTime() + input.validity_days * 86_400_000).toISOString(),
      ...totals,
      notes: input.notes?.trim() || null,
      internal_notes: input.internal_notes?.trim() || null,
      created_by: operator.id,
    })
    .select()
    .single();
  if (error) throw new Error(error.message);

  await insertQuoteItems(supabase, data.id, items);
  await logQuoteEvent(supabase, data.id, operator.id, 'created', {
    quote_number: data.quote_number,
    total: data.total,
    items: items.length,
  });
  revalidatePath('/admin/cotizaciones');
  return data as Quote;
}

export async function updateQuote(id: string, input: QuoteInput) {
  const { supabase, operator } = await requireOperator();
  const items = validateQuoteInput(input);
  const taxRate = input.tax_rate ?? 16;
  const totals = computeQuoteTotals(items, taxRate);

  const { data: old } = await supabase.from('quotes').select('*').eq('id', id).single();
  if (!old) throw new Error('Cotización no encontrada');
  if (old.status === 'won' || old.status === 'lost') {
    throw new Error('Una cotización cerrada no se puede editar');
  }

  const now = new Date();
  const { data, error } = await supabase
    .from('quotes')
    .update({
      client_id: input.client_id || null,
      prospect_name: input.prospect_name?.trim() || null,
      prospect_rif: input.prospect_rif?.trim() || null,
      prospect_email: input.prospect_email?.trim() || null,
      prospect_phone: input.prospect_phone?.trim() || null,
      validity_days: input.validity_days,
      currency: (input.currency ?? 'USD').toUpperCase(),
      tax_rate: taxRate,
      valid_until: new Date(now.getTime() + input.validity_days * 86_400_000).toISOString(),
      ...totals,
      notes: input.notes?.trim() || null,
      internal_notes: input.internal_notes?.trim() || null,
      updated_at: now.toISOString(),
    })
    .eq('id', id)
    .select()
    .single();
  if (error) throw new Error(error.message);

  await supabase.from('quote_items').delete().eq('quote_id', id);
  await insertQuoteItems(supabase, id, items);
  await logQuoteEvent(supabase, id, operator.id, 'edited', {
    quote_number: old.quote_number,
    total: data.total,
    items: items.length,
  });
  revalidatePath('/admin/cotizaciones');
  revalidatePath(`/admin/cotizaciones/${id}`);
  return data as Quote;
}

export async function sendQuote(id: string) {
  const { supabase, operator } = await requireOperator();
  const { data: old } = await supabase.from('quotes').select('*').eq('id', id).single();
  if (!old) throw new Error('Cotización no encontrada');
  if (old.status !== 'draft') throw new Error('Solo se pueden enviar borradores');

  const now = new Date().toISOString();
  const { error } = await supabase
    .from('quotes')
    .update({ status: 'sent', sent_at: now, sent_by: operator.id, updated_at: now })
    .eq('id', id);
  if (error) throw new Error(error.message);

  await logQuoteEvent(supabase, id, operator.id, 'sent', { quote_number: old.quote_number });
  revalidatePath('/admin/cotizaciones');
  revalidatePath(`/admin/cotizaciones/${id}`);
}

export async function winQuote(id: string, reason?: string) {
  const { supabase, operator } = await requireAdmin();
  const aal2 = await requireAal2(supabase);
  const { data: old } = await supabase.from('quotes').select('*').eq('id', id).single();
  if (!old) throw new Error('Cotización no encontrada');
  if (old.status === 'won' || old.status === 'lost') throw new Error('La cotización ya está cerrada');

  const now = new Date().toISOString();
  const { error } = await supabase
    .from('quotes')
    .update({
      status: 'won',
      closed_by: operator.id,
      closed_at: now,
      close_reason: reason?.trim() || null,
      updated_at: now,
    })
    .eq('id', id);
  if (error) throw new Error(error.message);

  await logQuoteEvent(supabase, id, operator.id, 'won', {
    quote_number: old.quote_number,
    total: old.total,
    reason: reason ?? null,
  });
  revalidatePath('/admin/cotizaciones');
  revalidatePath(`/admin/cotizaciones/${id}`);
  return { totp: aal2 };
}

export async function loseQuote(id: string, reason: string) {
  const { supabase, operator } = await requireAdmin();
  const aal2 = await requireAal2(supabase);
  if (!reason?.trim()) throw new Error('Indica el motivo de la pérdida');
  const { data: old } = await supabase.from('quotes').select('*').eq('id', id).single();
  if (!old) throw new Error('Cotización no encontrada');
  if (old.status === 'won' || old.status === 'lost') throw new Error('La cotización ya está cerrada');

  const now = new Date().toISOString();
  const { error } = await supabase
    .from('quotes')
    .update({
      status: 'lost',
      closed_by: operator.id,
      closed_at: now,
      close_reason: reason.trim(),
      updated_at: now,
    })
    .eq('id', id);
  if (error) throw new Error(error.message);

  await logQuoteEvent(supabase, id, operator.id, 'lost', {
    quote_number: old.quote_number,
    reason: reason.trim(),
  });
  revalidatePath('/admin/cotizaciones');
  revalidatePath(`/admin/cotizaciones/${id}`);
  return { totp: aal2 };
}

export async function deleteQuote(id: string) {
  const { supabase, operator } = await requireOperator();
  const { data: old } = await supabase.from('quotes').select('*').eq('id', id).single();
  if (!old) throw new Error('Cotización no encontrada');
  if (old.status !== 'draft') throw new Error('Solo se pueden eliminar borradores');

  const { error } = await supabase.from('quotes').delete().eq('id', id);
  if (error) throw new Error(error.message);
  await logQuoteEvent(supabase, null, operator.id, 'edited', {
    quote_number: old.quote_number,
    deleted_draft: true,
  });
  revalidatePath('/admin/cotizaciones');
}

async function logQuoteEvent(
  supabase: Awaited<ReturnType<typeof createClient>>,
  quoteId: string | null,
  operatorId: string,
  action: 'created' | 'sent' | 'won' | 'lost' | 'edited',
  payload: Record<string, unknown>,
) {
  const { error } = await supabase.from('quote_events').insert({
    quote_id: quoteId,
    operator_id: operatorId,
    action,
    payload,
  });
  if (error) console.error('quote_events insert failed', error);
}

export async function getQuote(id: string): Promise<{ quote: Quote; items: QuoteItem[] } | null> {
  const { supabase } = await requireOperator();
  const [{ data: quote }, { data: items }] = await Promise.all([
    supabase.from('v_quotes').select('*').eq('id', id).single(),
    supabase
      .from('quote_items')
      .select('*, products(name)')
      .eq('quote_id', id)
      .order('sort_order'),
  ]);
  if (!quote) return null;
  return {
    quote: quote as Quote,
    items: (items ?? []).map((i: Record<string, unknown>) => ({
      ...(i as unknown as QuoteItem),
      product_name: (i.products as { name?: string } | null)?.name ?? null,
    })),
  };
}

export async function getQuoteEvents(quoteId: string): Promise<QuoteEvent[]> {
  const { supabase } = await requireOperator();
  const { data } = await supabase
    .from('quote_events')
    .select('*, operators(full_name, email)')
    .eq('quote_id', quoteId)
    .order('created_at', { ascending: false });
  return (data ?? []).map((e: Record<string, unknown>) => ({
    ...(e as unknown as QuoteEvent),
    operator_name: (e.operators as { full_name?: string; email?: string } | null)?.full_name
      ?? (e.operators as { email?: string } | null)?.email
      ?? null,
  }));
}
