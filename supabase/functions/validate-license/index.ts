// Edge Function: validate-license
// API de validación de licencias VELVET (consumida por VELVET Prices).
//
// Auth: header `x-api-key` con una clave registrada en public.api_keys
// (se guarda su SHA-256; la clave en claro solo se muestra una vez).
//
// Request:
//   POST /functions/v1/validate-license
//   { "license_key": "VLVT-..." }   ó   { "rif": "J-12345678-9" }
//
// Response 200:
//   { "valid": true, "license": {...}, "client": {...} }
// Cache-Control configurable vía settings.validation_ttl_seconds.

import { createClient } from 'jsr:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-api-key',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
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

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST' && req.method !== 'GET') {
    return json({ error: 'method_not_allowed' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false },
  });

  // --- 1. Autenticación por API key ---
  const apiKey = req.headers.get('x-api-key') ?? '';
  if (!apiKey) return json({ error: 'missing_api_key' }, 401);

  const keyHash = await sha256Hex(apiKey);
  const { data: keyRow, error: keyErr } = await supabase
    .from('api_keys')
    .select('id, name, active')
    .eq('key_hash', keyHash)
    .eq('active', true)
    .maybeSingle();

  if (keyErr || !keyRow) return json({ error: 'invalid_api_key' }, 401);

  // fire-and-forget: registrar uso
  supabase
    .from('api_keys')
    .update({ last_used_at: new Date().toISOString() })
    .eq('id', keyRow.id)
    .then(() => {});

  // --- 2. Parsear consulta ---
  let licenseKey: string | undefined;
  let rif: string | undefined;

  if (req.method === 'POST') {
    const body = await req.json().catch(() => ({}));
    licenseKey = body.license_key;
    rif = body.rif;
  } else {
    const url = new URL(req.url);
    licenseKey = url.searchParams.get('license_key') ?? undefined;
    rif = url.searchParams.get('rif') ?? undefined;
  }

  if (!licenseKey && !rif) {
    return json({ error: 'license_key_or_rif_required' }, 400);
  }

  // --- 3. TTL de caché desde settings ---
  const { data: ttlRow } = await supabase
    .from('settings')
    .select('value')
    .eq('key', 'validation_ttl_seconds')
    .maybeSingle();
  const ttl = Number(ttlRow?.value ?? 300);
  const cacheHeaders = { 'Cache-Control': `public, max-age=${ttl}, stale-while-revalidate=${ttl * 2}` };

  // --- 4. Consultar licencia ---
  let query = supabase
    .from('v_licenses')
    .select(
      'id, license_key, product, product_id, product_name, status, effective_status, starts_at, expires_at, ' +
      'duration_days, payment_condition, payment_status, payment_due_at, ' +
      'max_consultants, max_assets, max_devices, client_rif, client_name, amount, currency',
    );

  query = licenseKey ? query.eq('license_key', licenseKey) : query.eq('client_rif', rif!);

  const { data: licenses, error } = await query;
  if (error) return json({ error: 'query_failed', detail: error.message }, 500);

  // Códigos de producto (catálogo)
  const productIds = [...new Set((licenses ?? []).map((l) => l.product_id).filter(Boolean))];
  const productCodes = new Map<string, string>();
  if (productIds.length) {
    const { data: prods } = await supabase.from('products').select('id, code').in('id', productIds);
    for (const p of prods ?? []) productCodes.set(p.id, p.code);
  }

  // Dispositivos activos por licencia
  const licenseIds = (licenses ?? []).map((l) => l.id);
  const activeDevices = new Map<string, number>();
  if (licenseIds.length) {
    const { data: devs } = await supabase
      .from('license_devices')
      .select('license_id')
      .in('license_id', licenseIds)
      .eq('status', 'active');
    for (const d of devs ?? []) {
      activeDevices.set(d.license_id, (activeDevices.get(d.license_id) ?? 0) + 1);
    }
  }

  const now = Date.now();
  const normalize = (l: Record<string, unknown>) => {
    const expires = new Date(l.expires_at as string).getTime();
    const pid = l.product_id as string | null;
    return {
      license_key: l.license_key,
      product: l.product_name ?? l.product,
      product_code: pid ? productCodes.get(pid) ?? null : null,
      status: l.effective_status,
      valid: l.effective_status === 'active' || l.effective_status === 'expiring_soon',
      starts_at: l.starts_at,
      expires_at: l.expires_at,
      days_remaining: Math.max(0, Math.ceil((expires - now) / 86_400_000)),
      payment_condition: l.payment_condition,
      payment_status: l.payment_status,
      payment_due_at: l.payment_due_at,
      limits: {
        max_consultants: l.max_consultants ?? null,
        max_assets: l.max_assets ?? null,
        max_devices: l.max_devices ?? 1,
        devices_active: activeDevices.get(l.id as string) ?? 0,
      },
      amount: l.amount,
      currency: l.currency,
      client: { rif: l.client_rif, name: l.client_name },
    };
  };

  if (licenseKey) {
    const lic = licenses?.[0];
    if (!lic) return json({ valid: false, error: 'license_not_found' }, 404, cacheHeaders);
    return json({ valid: normalize(lic).valid, license: normalize(lic) }, 200, cacheHeaders);
  }

  // Consulta por RIF: todas las licencias del cliente
  return json({ licenses: (licenses ?? []).map(normalize) }, 200, cacheHeaders);
});
