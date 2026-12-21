import type { SupabaseClient } from '@supabase/supabase-js';
import { createClient as createBrowserClient } from '@/app/lib/supabase/client';

// Sube un comprobante de pago al bucket privado `comprobantes`.
// Devuelve la ruta dentro del bucket (se guarda en licenses.attachment_path).
export async function uploadComprobante(
  supabase: SupabaseClient,
  file: File,
  operatorId: string,
): Promise<string> {
  const ext = file.name.split('.').pop()?.toLowerCase() || 'bin';
  const path = `${operatorId}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from('comprobantes').upload(path, file, {
    cacheControl: '3600',
    upsert: false,
  });
  if (error) throw new Error(`No se pudo subir el comprobante: ${error.message}`);
  return path;
}

// URL firmada temporal para ver/descargar un comprobante.
export async function getComprobanteUrl(path: string): Promise<string | null> {
  const supabase = createBrowserClient();
  const { data, error } = await supabase.storage
    .from('comprobantes')
    .createSignedUrl(path, 300);
  if (error) return null;
  return data.signedUrl;
}
