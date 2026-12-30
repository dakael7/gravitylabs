import { createClient } from '@/app/lib/supabase/client';
import { getSupabaseEnv } from '@/app/lib/supabase/env';

// ============================================================
// UPLOAD DIRECTO A SUPABASE STORAGE (cliente, vía XHR)
// Sube el archivo desde el navegador directo al bucket público
// "descargas" con progreso real (XMLHttpRequest.upload) — las
// Server Actions tienen ~1 MB de límite y storage-js 2.x no
// expone onUploadProgress en .upload().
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

function xhrUpload(opts: {
  endpoint: string;
  anonKey: string;
  token: string;
  file: File;
  onProgress?: (pct: number) => void;
}): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', opts.endpoint);
    xhr.setRequestHeader('apikey', opts.anonKey);
    xhr.setRequestHeader('Authorization', `Bearer ${opts.token}`);
    xhr.setRequestHeader('Content-Type', opts.file.type || 'application/octet-stream');
    xhr.setRequestHeader('x-upsert', 'false');
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) {
        opts.onProgress?.(Math.min(100, Math.round((e.loaded / e.total) * 100)));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        opts.onProgress?.(100);
        resolve();
        return;
      }
      let msg = `Error ${xhr.status} al subir el archivo`;
      try {
        const body = JSON.parse(xhr.responseText) as { message?: string; error?: string };
        msg = body.message || body.error || msg;
      } catch {
        /* respuesta no-JSON */
      }
      reject(new Error(msg));
    };
    xhr.onerror = () => reject(new Error('Error de red durante la subida'));
    xhr.onabort = () => reject(new Error('Subida cancelada'));
    xhr.send(opts.file);
  });
}

export async function uploadToDescargasBucket(
  file: File,
  opts: {
    scope: 'release' | 'icon';
    appId: string;
    platform?: string;
    onProgress?: (pct: number) => void;
  },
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

  const { url, anonKey } = getSupabaseEnv();
  const encodedPath = path.split('/').map(encodeURIComponent).join('/');
  await xhrUpload({
    endpoint: `${url}/storage/v1/object/descargas/${encodedPath}`,
    anonKey,
    token: session.access_token,
    file,
    onProgress: opts.onProgress,
  });

  return {
    path,
    url: `${url}/storage/v1/object/public/descargas/${path}`,
    sizeBytes: file.size,
    sizeLabel: fmtBytes(file.size),
    sha256: await sha256Hex(file),
  };
}
