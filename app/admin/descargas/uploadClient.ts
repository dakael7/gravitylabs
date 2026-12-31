import { upload } from '@vercel/blob/client';

// ============================================================
// UPLOAD DIRECTO A VERCEL BLOB (cliente)
// Sube desde el navegador con progreso real. El token lo genera
// /api/blob-upload solo para operadores autenticados.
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
  opts: {
    scope: 'release' | 'icon';
    appId: string;
    platform?: string;
    onProgress?: (pct: number) => void;
  },
): Promise<UploadResult> {
  if (file.size === 0) throw new Error('Archivo vacío');
  if (file.size > 500 * 1024 * 1024) throw new Error('El archivo supera 500 MB');

  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const path =
    opts.scope === 'icon'
      ? `icons/${opts.appId}-${Date.now()}-${safeName}`
      : `releases/${opts.appId}/${opts.platform ?? 'web'}/${Date.now()}-${safeName}`;

  const blob = await upload(`descargas/${path}`, file, {
    access: 'public',
    handleUploadUrl: '/api/blob-upload',
    contentType: file.type || undefined,
    onUploadProgress: (p) => {
      const pct =
        typeof p.percentage === 'number'
          ? p.percentage
          : p.total > 0
            ? Math.round((p.loaded / p.total) * 100)
            : 0;
      opts.onProgress?.(Math.min(100, Math.max(0, Math.round(pct))));
    },
  });

  return {
    path,
    url: blob.url,
    sizeBytes: file.size,
    sizeLabel: fmtBytes(file.size),
    sha256: await sha256Hex(file),
  };
}
