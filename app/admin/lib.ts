// Tipos y helpers compartidos del panel admin de licencias.

export type OperatorRole = 'admin' | 'analyst' | 'operator'; // 'operator' = legado, equivale a analista
export type LicenseStatus = 'active' | 'suspended' | 'revoked' | 'pending';
export type EffectiveStatus =
  | 'active'
  | 'expiring_soon'
  | 'expired'
  | 'suspended'
  | 'revoked'
  | 'pending_payment'
  | 'pending'
  | 'archived';
export type PaymentCondition = 'cash' | 'credit';
export type PaymentStatus = 'paid' | 'pending' | 'overdue';

export interface Operator {
  id: string;
  email: string;
  full_name: string;
  first_name?: string;
  last_name?: string;
  role: OperatorRole;
  active: boolean;
  signature_path?: string | null;
  job_title?: string | null;
  created_at: string;
}

export interface Product {
  id: string;
  code: string;
  name: string;
  description: string | null;
  version: string | null;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export type DeviceRecordStatus = 'active' | 'inactive';
// Estado de conexión derivado del heartbeat
export type DeviceConnection = 'online' | 'offline' | 'inactive';

export interface LicenseDevice {
  id: string;
  license_id: string;
  product_id: string;
  device_id: string;
  device_name: string | null;
  status: DeviceRecordStatus;
  activated_at: string;
  last_seen_at: string | null;
  deactivated_at: string | null;
  deactivate_reason: string | null;
  created_at: string;
  updated_at: string;
  // joins opcionales
  license_key?: string;
  client_name?: string;
  client_rif?: string;
  product_name?: string;
  product_code?: string;
}

export interface Client {
  id: string;
  rif: string;
  name: string;
  legal_name: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  fiscal_data: Record<string, unknown>;
  notes: string | null;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface License {
  id: string;
  license_key: string;
  client_id: string;
  product: string;
  product_id?: string | null;
  product_name?: string | null;
  max_devices?: number;
  duration_days: number;
  starts_at: string;
  expires_at: string;
  payment_condition: PaymentCondition;
  payment_status: PaymentStatus;
  amount: number | null;
  currency: string;
  payment_due_at: string | null;
  payment_ref: string | null;
  attachment_path: string | null;
  max_consultants: number | null;
  max_assets: number | null;
  notes: string | null;
  status: LicenseStatus;
  effective_status: EffectiveStatus;
  days_remaining?: number | null;
  client_rif?: string;
  client_name?: string;
  created_by_name?: string | null;
  approved_by_name?: string | null;
  renewed_from_id: string | null;
  approved_by?: string | null;
  revoked_by: string | null;
  revoke_reason: string | null;
  archived_at?: string | null;
  archived_by?: string | null;
  archive_reason?: string | null;
  created_at: string;
  updated_at: string;
}

export interface LicenseEvent {
  id: string;
  license_id: string | null;
  client_id: string | null;
  operator_id: string | null;
  action: string;
  payload: Record<string, unknown>;
  totp_verified: boolean;
  created_at: string;
  operator_name?: string | null;
}

export const STATUS_LABELS: Record<EffectiveStatus, string> = {
  active: 'Activa',
  expiring_soon: 'Por vencer',
  expired: 'Vencida',
  suspended: 'Suspendida',
  revoked: 'Revocada',
  pending_payment: 'Pendiente de pago',
  pending: 'Pendiente de aprobación',
  archived: 'Archivada',
};

export const STATUS_STYLES: Record<EffectiveStatus, string> = {
  active: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
  expiring_soon: 'bg-amber-500/15 text-amber-300 border-amber-400/30',
  expired: 'bg-red-500/15 text-red-300 border-red-400/30',
  suspended: 'bg-orange-500/15 text-orange-300 border-orange-400/30',
  revoked: 'bg-zinc-500/15 text-zinc-400 border-zinc-400/30',
  pending_payment: 'bg-cyan-500/15 text-cyan-300 border-cyan-400/30',
  pending: 'bg-violet-500/15 text-violet-300 border-violet-400/30',
  archived: 'bg-zinc-500/15 text-zinc-400 border-zinc-500/30',
};

export const ROLE_LABELS: Record<OperatorRole, string> = {
  admin: 'Administrador',
  analyst: 'Analista',
  operator: 'Operador (legado)',
};

// ---------------------------------------------------------------
// COTIZACIONES
// ---------------------------------------------------------------
export type QuoteStatus = 'draft' | 'sent' | 'won' | 'lost';
export type QuoteEffectiveStatus =
  | 'draft'
  | 'sent'
  | 'expiring_soon'
  | 'expired'
  | 'won'
  | 'lost';

export interface Quote {
  id: string;
  quote_number: string;
  client_id: string | null;
  prospect_name: string | null;
  prospect_rif: string | null;
  prospect_email: string | null;
  prospect_phone: string | null;
  status: QuoteStatus;
  currency: string;
  tax_rate: number;
  validity_days: number;
  issued_at: string;
  valid_until: string;
  subtotal: number;
  tax_amount: number;
  total: number;
  notes: string | null;
  internal_notes: string | null;
  created_by: string | null;
  sent_at: string | null;
  sent_by: string | null;
  closed_by: string | null;
  closed_at: string | null;
  close_reason: string | null;
  invoice_id: string | null;
  created_at: string;
  updated_at: string;
  // joins de v_quotes
  client_name?: string | null;
  client_rif?: string | null;
  client_legal_name?: string | null;
  created_by_name?: string | null;
  sent_by_name?: string | null;
  closed_by_name?: string | null;
  effective_status?: QuoteEffectiveStatus;
  days_to_expiry?: number;
}

export interface QuoteItem {
  id: string;
  quote_id: string;
  product_id: string | null;
  description: string;
  quantity: number;
  unit_price: number;
  sort_order: number;
  created_at: string;
  product_name?: string | null;
}

export interface QuoteEvent {
  id: string;
  quote_id: string | null;
  operator_id: string | null;
  action: string;
  payload: Record<string, unknown>;
  created_at: string;
  operator_name?: string | null;
}

// ---------- Workspace (chats, cuadernos, notas) ----------

export type NotebookPermission = 'viewer' | 'editor';
export type NotePermission = 'viewer' | 'commenter' | 'editor';
export type NoteAccess = 'owner' | NotePermission;

export interface Chat {
  id: string;
  name: string | null;
  created_by: string;
  created_at: string;
  is_group?: boolean;
  members?: ChatMember[];
  last_message?: { body: string; created_at: string; author_name?: string | null } | null;
  unread?: number;
}

export interface ChatMember {
  chat_id: string;
  operator_id: string;
  last_read_at: string | null;
  joined_at: string;
  operator_name?: string | null;
  operator_email?: string | null;
}

export interface ChatMessage {
  id: string;
  chat_id: string;
  author_id: string;
  body: string;
  created_at: string;
  author_name?: string | null;
}

export interface Notebook {
  id: string;
  title: string;
  description: string;
  owner_id: string;
  created_at: string;
  updated_at: string;
  my_permission?: 'owner' | NotebookPermission;
  members?: NotebookMember[];
  note_count?: number;
}

export interface NotebookMember {
  notebook_id: string;
  operator_id: string;
  permission: NotebookPermission;
  operator_name?: string | null;
  operator_email?: string | null;
}

export interface Note {
  id: string;
  title: string;
  content: string;
  notebook_id: string | null;
  owner_id: string;
  created_at: string;
  updated_at: string;
  owner_name?: string | null;
  my_access?: NoteAccess;
  comment_count?: number;
}

export interface NoteShare {
  note_id: string;
  operator_id: string;
  permission: NotePermission;
  operator_name?: string | null;
  operator_email?: string | null;
}

export interface NoteComment {
  id: string;
  note_id: string;
  author_id: string;
  body: string;
  created_at: string;
  author_name?: string | null;
}

export const NOTE_PERMISSION_LABELS: Record<NotePermission, string> = {
  viewer: 'Ver',
  commenter: 'Comentar',
  editor: 'Editar',
};

export const NOTE_PERMISSION_STYLES: Record<NotePermission, string> = {
  viewer: 'bg-zinc-500/15 text-zinc-300 border-zinc-400/30',
  commenter: 'bg-amber-500/15 text-amber-300 border-amber-400/30',
  editor: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
};

export const QUOTE_STATUS_LABELS: Record<QuoteEffectiveStatus, string> = {
  draft: 'Borrador',
  sent: 'Enviada',
  expiring_soon: 'Por vencer',
  expired: 'Vencida',
  won: 'Ganada',
  lost: 'Perdida',
};

export const QUOTE_STATUS_STYLES: Record<QuoteEffectiveStatus, string> = {
  draft: 'bg-zinc-500/15 text-zinc-300 border-zinc-400/30',
  sent: 'bg-cyan-500/15 text-cyan-300 border-cyan-400/30',
  expiring_soon: 'bg-amber-500/15 text-amber-300 border-amber-400/30',
  expired: 'bg-red-500/15 text-red-300 border-red-400/30',
  won: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
  lost: 'bg-zinc-500/15 text-zinc-400 border-zinc-400/30',
};

export const QUOTE_EVENT_LABELS: Record<string, string> = {
  created: 'Creada',
  sent: 'Enviada al cliente',
  won: 'Ganada / Cerrada',
  lost: 'Perdida',
  edited: 'Editada',
};

export const EVENT_LABELS: Record<string, string> = {
  issued: 'Emitida',
  renewed: 'Renovada',
  extended: 'Extendida',
  device_activated: 'Dispositivo activado',
  device_deactivated: 'Dispositivo desactivado',
  archived: 'Archivada',
  unarchived: 'Desarchivada',
  suspended: 'Suspendida',
  reactivated: 'Reactivada',
  revoked: 'Revocada',
  payment_registered: 'Pago registrado',
  edited: 'Editada',
  submitted: 'Enviada a aprobación',
  approved: 'Aprobada',
  rejected: 'Rechazada',
  client_created: 'Cliente creado',
  operator_created: 'Operador registrado',
  api_key_created: 'API key creada',
  api_key_revoked: 'API key revocada',
};

export function fmtDate(iso: string | null | undefined) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('es-VE', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function fmtDateTime(iso: string | null | undefined) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('es-VE', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function fmtMoney(amount: number | null, currency = 'USD') {
  if (amount === null || amount === undefined) return '—';
  return `${currency} ${amount.toLocaleString('es-VE', { minimumFractionDigits: 2 })}`;
}

export function daysUntil(iso: string | null | undefined) {
  if (!iso) return null;
  return Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000);
}
