// Edge Function: license-device
// API de activación y heartbeat de licencias por dispositivo.
// La consumen los softwares licenciados (VELVET Prices y futuros productos).
//
// Auth: header `x-api-key` con una clave de public.api_keys (SHA-256).
//
// Request: POST /functions/v1/license-device
//   { "action": "activate",   "license_key": "VLVT-...", "device_id": "HWID",
//     "device_name": "CAJA-01", "product_code": "velvet-prices" }
//   { "action": "heartbeat",  "license_key": "VLVT-...", "device_id": "HWID" }
//   { "action": "deactivate", "license_key": "VLVT-...", "device_id": "HWID",
//     "reason": "desinstalación" }
//   { "action": "status",     "license_key": "VLVT-...", "device_id": "HWID" }
//
// Reglas:
//  · product_code (si se envía) debe coincidir con el producto de la licencia.
//  · La licencia debe estar vigente (no expirada/suspendida/revocada/pendiente).
//  · Máximo max_devices dispositivos activos por licencia.
//  · Un device_id solo puede tener UNA licencia activa a la vez (cualquier software).

import { createClient } from 'jsr:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-api-key',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200, extraHeaders: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json', ...extraHeaders },
  });
}

async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

// Estados en los que el software puede operar
const USABLE = new Set(['active', 'expiring_soon', 'pending_payment']);

type LicenseRow = {
  id: string;
  license_key: string;
  product: string;
  product_id: string | null;
  product_name: string | null;
  max_devices: number;
  max_consultants: number | null;
  max_assets: number | null;
  effective_status: string;
  status: string;
  starts_at: string;
  expires_at: string;
  payment_condition: string;
  payment_status: string;
  client_rif: string;
  client_name: string;
};

function licensePayload(l: LicenseRow, productCode: string | null, devices?: unknown[]) {
  const now = Date.now();
  const expires = new Date(l.expires_at).getTime();
  return {
    license_key: l.license_key,
    product: { code: productCode, name: l.product_name ?? l.product },
    status: l.effective_status,
    usable: USABLE.has(l.effective_status),
    starts_at: l.starts_at,
    expires_at: l.expires_at,
    days_remaining: Math.max(0, Math.ceil((expires - now) / 86_400_000)),
    payment_condition: l.payment_condition,
    payment_status: l.payment_status,
    limits: { max_consultants: l.max_consultants, max_assets: l.max_assets, max_devices: l.max_devices },
    client: { rif: l.client_rif, name: l.client_name },
    ...(devices ? { devices } : {}),
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  // --- 1. API key ---
  const apiKey = req.headers.get('x-api-key') ?? '';
  if (!apiKey) return json({ error: 'missing_api_key' }, 401);
  const { data: keyRow } = await supabase
    .from('api_keys')
    .select('id')
    .eq('key_hash', await sha256Hex(apiKey))
    .eq('active', true)
    .maybeSingle();
  if (!keyRow) return json({ error: 'invalid_api_key' }, 401);
  supabase.from('api_keys').update({ last_used_at: new Date().toISOString() }).eq('id', keyRow.id).then(() => {});

  // --- 2. Body ---
  const body = await req.json().catch(() => ({}));
  const action = String(body.action ?? '');
  const licenseKey = String(body.license_key ?? '').trim();
  const deviceId = String(body.device_id ?? '').trim();
  const deviceName = body.device_name ? String(body.device_name).slice(0, 120) : null;
  const productCode = body.product_code ? String(body.product_code).trim() : null;
  const reason = body.reason ? String(body.reason).slice(0, 300) : null;

  const noStore = { 'Cache-Control': 'no-store' };
  if (!licenseKey) return json({ error: 'license_key_required' }, 400, noStore);
  if (['activate', 'heartbeat', 'deactivate', 'status'].includes(action) && !deviceId && action !== 'status') {
    return json({ error: 'device_id_required' }, 400, noStore);
  }
  if (!['activate', 'heartbeat', 'deactivate', 'status'].includes(action)) {
    return json({ error: 'invalid_action' }, 400, noStore);
  }

  // --- 3. Licencia + producto ---
  const { data: lic } = await supabase
    .from('v_licenses')
    .select(
      'id, license_key, product, product_id, product_name, max_devices, max_consultants, max_assets, ' +
      'effective_status, status, starts_at, expires_at, payment_condition, payment_status, client_rif, client_name',
    )
    .eq('license_key', licenseKey)
    .maybeSingle();
  if (!lic) return json({ error: 'license_not_found' }, 404, noStore);
  const license = lic as LicenseRow;

  let prodCode: string | null = null;
  if (license.product_id) {
    const { data: prod } = await supabase.from('products').select('code').eq('id', license.product_id).maybeSingle();
    prodCode = prod?.code ?? null;
  }

  // La licencia de un software no puede activarse en otro
  if (productCode && prodCode && productCode !== prodCode) {
    return json({ error: 'product_mismatch', expected: prodCode }, 403, noStore);
  }

  const payload = () => licensePayload(license, prodCode);

  // --- 4. Acciones ---
  if (action === 'status') {
    const { data: devices } = await supabase
      .from('license_devices')
      .select('device_id, device_name, status, activated_at, last_seen_at, deactivated_at')
      .eq('license_id', license.id)
      .order('activated_at', { ascending: false });
    return json({ ...payload(), devices: devices ?? [] }, 200, noStore);
  }

  // Localizar el registro de dispositivo de esta licencia
  const { data: dev } = await supabase
    .from('license_devices')
    .select('*')
    .eq('license_id', license.id)
    .eq('device_id', deviceId)
    .maybeSingle();

  if (action === 'heartbeat') {
    if (!dev || dev.status !== 'active') {
      return json({ error: 'device_not_active', hint: 'activate_required' }, 409, noStore);
    }
    await supabase
      .from('license_devices')
      .update({ last_seen_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq('id', dev.id);
    const usable = USABLE.has(license.effective_status);
    return json(
      {
        ok: true,
        license_status: license.effective_status,
        action_hint: usable ? 'keep_running' : 'deactivate',
        expires_at: license.expires_at,
        days_remaining: payload().days_remaining,
        server_time: new Date().toISOString(),
      },
      200,
      noStore,
    );
  }

  if (action === 'deactivate') {
    if (!dev || dev.status !== 'active') {
      return json({ error: 'device_not_active' }, 409, noStore);
    }
    await supabase
      .from('license_devices')
      .update({
        status: 'inactive',
        deactivated_at: new Date().toISOString(),
        deactivate_reason: reason,
        updated_at: new Date().toISOString(),
      })
      .eq('id', dev.id);
    await supabase.from('license_events').insert({
      license_id: license.id,
      action: 'device_deactivated',
      payload: { device_id: deviceId, device_name: deviceName, reason },
    });
    return json({ ok: true, status: 'inactive' }, 200, noStore);
  }

  // action === 'activate'
  if (!USABLE.has(license.effective_status)) {
    return json({ error: 'license_not_usable', license_status: license.effective_status, ...payload() }, 403, noStore);
  }

  // ¿El dispositivo ya tiene OTRA licencia activa? (cualquier software)
  const { data: otherActive } = await supabase
    .from('license_devices')
    .select('id')
    .eq('device_id', deviceId)
    .eq('status', 'active')
    .neq('license_id', license.id)
    .maybeSingle();
  if (otherActive) {
    return json({ error: 'device_has_other_license' }, 409, noStore);
  }

  const nowIso = new Date().toISOString();
  if (dev) {
    // Reactivación del mismo par licencia+dispositivo
    const { error } = await supabase
      .from('license_devices')
      .update({
        status: 'active',
        device_name: deviceName ?? dev.device_name,
        last_seen_at: nowIso,
        deactivated_at: null,
        deactivate_reason: null,
        activated_at: nowIso,
        updated_at: nowIso,
      })
      .eq('id', dev.id);
    if (error) return json({ error: 'db_error', detail: error.message }, 500, noStore);
  } else {
    // Cupo de dispositivos
    const { count } = await supabase
      .from('license_devices')
      .select('id', { count: 'exact', head: true })
      .eq('license_id', license.id)
      .eq('status', 'active');
    if ((count ?? 0) >= license.max_devices) {
      return json({ error: 'max_devices_reached', max_devices: license.max_devices }, 409, noStore);
    }
    const { error } = await supabase.from('license_devices').insert({
      license_id: license.id,
      product_id: license.product_id,
      device_id: deviceId,
      device_name: deviceName,
      status: 'active',
      activated_at: nowIso,
      last_seen_at: nowIso,
    });
    if (error) {
      // 23505 = índice único: el dispositivo ya tiene licencia activa
      if (error.code === '23505') return json({ error: 'device_has_other_license' }, 409, noStore);
      return json({ error: 'db_error', detail: error.message }, 500, noStore);
    }
    await supabase.from('license_events').insert({
      license_id: license.id,
      action: 'device_activated',
      payload: { device_id: deviceId, device_name: deviceName, max_devices: license.max_devices },
    });
  }

  return json({ ok: true, activated: true, ...payload() }, 200, noStore);
});
