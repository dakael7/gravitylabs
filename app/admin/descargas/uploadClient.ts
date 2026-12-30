import { createClient } from '@/app/lib/supabase/client';
import { getSupabaseEnv } from '@/app/lib/supabase/env';

// ============================================================
// UPLOAD DIRECTO A SUPABASE STORAGE (cliente)
// Sube el archivo desde el navegador directo al bucket público
// "descargas" — evita el límite de ~1 MB del body de las
// Server Actions para instaladores grandes (APK/EXE de decenas de MB).
// RLS: solo operadores activos pueden escribir en el bucket.
// ============================================================

export interface UploadResult {
  path: string;
  url: string;
  sizeBytes: number;
  sizeLabel: string;
  sha256: string;
}

function fmtBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

async function sha256Hex(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function uploadToDescargasBucket(
  file: File,
  opts: { scope: 'release' | 'icon'; appId: string; platform?: string },
): Promise<UploadResult> {
  if (file.size === 0) throw new Error('Archivo vacío');
  if (file.size > 500 * 1024 * 1024) throw new Error('El archivo supera 500 MB');

  const supabase = createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw new Error('Sesión expirada — recarga e inténtalo de nuevo');

  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const path =
    opts.scope === 'icon'
      ? `icons/${opts.appId}-${Date.now()}-${safeName}`
      : `releases/${opts.appId}/${opts.platform ?? 'web'}/${Date.now()}-${safeName}`;

  const { error } = await supabase.storage
    .from('descargas')
    .upload(path, file, {
      contentType: file.type || 'application/octet-stream',
      upsert: false,
    });
  if (error) throw new Error(error.message);

  const { url } = getSupabaseEnv();
  return {
    path,
    url: `${url}/storage/v1/object/public/descargas/${path}`,
    sizeBytes: file.size,
    sizeLabel: fmtBytes(file.size),
    sha256: await sha256Hex(file),
  };
}
