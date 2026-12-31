import { upload } from '@vercel/blob/client';
import { logClient } from '../lib/clientLog';

// ============================================================
// UPLOAD DIRECTO A VERCEL BLOB (cliente)
// Sube desde el navegador con progreso real. El token lo genera
// /api/blob-upload solo para operadores autenticados.
// ============================================================

export type UploadScope = 'release' | 'icon';

export interface UploadResult {
  path: string;
  url: string;
  sizeBytes: number;
  sizeLabel: string;
  sha256: string;
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

const fmtBytes = formatBytes;

// ---------------------------------------------------------------
// Instrumentación de red: el cliente de Blob reintenta en silencio.
// Parcheamos window.fetch durante la subida para registrar el
// status HTTP y el cuerpo del error de cada intento fallido.
// ---------------------------------------------------------------

let fetchPatchCount = 0;
const originalFetch = typeof window !== 'undefined' ? window.fetch : null;

function isBlobUrl(url: string) {
  return /blob\.vercel-storage\.com|vercel\.com\/api\/blob|\/api\/blob-upload/.test(url);
}

function patchFetch() {
  if (typeof window === 'undefined' || !originalFetch) return () => {};
  fetchPatchCount += 1;
  if (fetchPatchCount === 1) {
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      try {
        const res = await originalFetch(input, init);
        if (!res.ok && isBlobUrl(url)) {
          res
            .clone()
            .text()
            .then((body) => {
              logClient(
                'cliente:uploads',
                'warn',
                `Blob HTTP ${res.status} en ${new URL(url, location.href).pathname}`,
                { status: res.status, body: body.slice(0, 500) },
              );
            })
            .catch(() => {});
        }
        return res;
      } catch (err) {
        if (isBlobUrl(url)) {
          logClient('cliente:uploads', 'error', `Error de red subiendo a Blob: ${url}`, {
            error: err instanceof Error ? err.message : String(err),
          });
        }
        throw err;
      }
    };
  }
  return () => {
    fetchPatchCount -= 1;
    if (fetchPatchCount <= 0 && originalFetch) {
      fetchPatchCount = 0;
      window.fetch = originalFetch;
    }
  };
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
  opts: {
    scope: UploadScope;
    appId: string;
    platform?: string;
    signal?: AbortSignal;
    onProgress?: (pct: number) => void;
    // Se dispara cuando el cliente de Blob reintenta el PUT
    // (el progreso cae bruscamente = nuevo intento).
    onAttempt?: (attempt: number) => void;
  },
): Promise<UploadResult> {
  if (file.size === 0) throw new Error('Archivo vacío');
  if (file.size > 500 * 1024 * 1024) throw new Error('El archivo supera 500 MB');

  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const path =
    opts.scope === 'icon'
      ? `icons/${opts.appId}-${Date.now()}-${safeName}`
      : `releases/${opts.appId}/${opts.platform ?? 'web'}/${Date.now()}-${safeName}`;

  // El cliente de Vercel Blob reintenta el PUT hasta 10 veces con
  // backoff si falla de forma recuperable; cada intento reinicia el
  // progreso. Detectamos la caída para reportar el reintento y
  // dejamos que el % baje (es la verdad: se está resubiendo).
  let lastPct = -1;
  let attempt = 0;
  const unpatch = patchFetch();
  let blob: Awaited<ReturnType<typeof upload>>;
  try {
    blob = await upload(`descargas/${path}`, file, {
      access: 'public',
      handleUploadUrl: '/api/blob-upload',
      contentType: file.type || undefined,
      abortSignal: opts.signal,
      onUploadProgress: (p) => {
        if (file.size <= 0) return;
        const pct = Math.min(100, Math.round((p.loaded / file.size) * 100));
        if (lastPct >= 0 && pct + 10 < lastPct) {
          attempt += 1;
          opts.onAttempt?.(attempt);
        }
        lastPct = pct;
        opts.onProgress?.(pct);
      },
    });
  } finally {
    unpatch();
  }

  return {
    path,
    url: blob.url,
    sizeBytes: file.size,
    sizeLabel: fmtBytes(file.size),
    sha256: await sha256Hex(file),
  };
}
