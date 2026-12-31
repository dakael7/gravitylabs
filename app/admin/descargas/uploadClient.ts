import { logClient } from '../lib/clientLog';

// ============================================================
// UPLOAD DIRECTO A VERCEL BLOB (cliente)
// Sube desde el navegador con progreso real. El token lo genera
// /api/blob-upload solo para operadores autenticados.
//
// NOTA: no usamos upload() de @vercel/blob/client porque envuelve
// el body en un ReadableStream (fetch duplex / chunked, sin
// Content-Length) y Vercel resetea la conexión con archivos
// grandes. Aquí hacemos el PUT con XMLHttpRequest: Content-Length
// real, progreso nativo y cancelación, igual que haría el SDK
// cuando no hay soporte de streams.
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

const BLOB_API_URL = 'https://vercel.com/api/blob';
const BLOB_API_VERSION = '13';
const MAX_ATTEMPTS = 3;

// Los errores de subida se propagan a uploadJobs, que los registra
// en debug_logs (fuente cliente:uploads) con el mensaje real.

function isAbort(err: unknown) {
  return err instanceof DOMException && err.name === 'AbortError';
}

async function sha256Hex(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

// Paso 1: pedir el client token a nuestro endpoint (maneja auth).
async function requestClientToken(
  pathname: string,
  signal?: AbortSignal,
): Promise<string> {
  const res = await fetch('/api/blob-upload', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      type: 'blob.generate-client-token',
      payload: { pathname, clientPayload: null, multipart: false },
    }),
    signal,
  });
  if (!res.ok) {
    let detail = '';
    try {
      detail = (await res.text()).slice(0, 300);
    } catch {}
    throw new Error(`Token de subida rechazado (${res.status})${detail ? `: ${detail}` : ''}`);
  }
  const { clientToken } = (await res.json()) as { clientToken?: string };
  if (!clientToken) throw new Error('Respuesta de token vacía');
  return clientToken;
}

interface BlobPutResult {
  url: string;
  downloadUrl?: string;
  pathname?: string;
  contentType?: string;
  contentDisposition?: string;
}

// Paso 2: PUT directo a la API de Blob con XHR (Content-Length real).
function putBlobWithXhr(args: {
  url: string;
  file: File;
  headers: Record<string, string>;
  signal?: AbortSignal;
  onProgress?: (pct: number) => void;
}): Promise<BlobPutResult> {
  const { url, file, headers, signal, onProgress } = args;
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let lastLoaded = 0;
    xhr.open('PUT', url);
    for (const [key, value] of Object.entries(headers)) {
      xhr.setRequestHeader(key, value);
    }
    xhr.upload.onprogress = (e) => {
      lastLoaded = e.loaded;
      if (e.lengthComputable && file.size > 0) {
        onProgress?.(Math.min(100, Math.round((e.loaded / file.size) * 100)));
      }
    };
    xhr.onload = () => {
      let data: (BlobPutResult & { error?: { message?: string }; message?: string }) | null =
        null;
      try {
        data = JSON.parse(xhr.responseText);
      } catch {}
      if (xhr.status >= 200 && xhr.status < 300 && data?.url) {
        resolve(data);
        return;
      }
      const detail =
        data?.error?.message ??
        data?.message ??
        xhr.responseText.slice(0, 300) ??
        `HTTP ${xhr.status}`;
      reject(new Error(`Blob HTTP ${xhr.status}: ${detail}`));
    };
    xhr.onerror = () =>
      reject(
        new Error(
          `Error de red subiendo a Blob (enviados ${lastLoaded}/${file.size} bytes)`,
        ),
      );
    xhr.ontimeout = () => reject(new Error('Tiempo de espera agotado subiendo a Blob'));
    xhr.onabort = () => reject(new DOMException('The user aborted the request.', 'AbortError'));
    if (signal) {
      if (signal.aborted) {
        xhr.abort();
        return;
      }
      signal.addEventListener('abort', () => xhr.abort(), { once: true });
    }
    xhr.send(file);
  });
}

export async function uploadToDescargasBucket(
  file: File,
  opts: {
    scope: UploadScope;
    appId: string;
    platform?: string;
    signal?: AbortSignal;
    onProgress?: (pct: number) => void;
    // Se dispara cuando un intento falla y va a reintentarse.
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
  const blobPathname = `descargas/${path}`;

  const clientToken = await requestClientToken(blobPathname, opts.signal);
  // vercel_blob_client_<storeId>_<base64(firma.payload)>
  const storeId = clientToken.split('_')[3] ?? '';
  const apiUrl = `${BLOB_API_URL}/?${new URLSearchParams({ pathname: blobPathname }).toString()}`;

  const headers: Record<string, string> = {
    authorization: `Bearer ${clientToken}`,
    'x-vercel-blob-store-id': storeId,
    'x-api-version': BLOB_API_VERSION,
    'x-api-blob-request-id': `${storeId}:${Date.now()}:${Math.random().toString(16).slice(2)}`,
    'x-content-length': String(file.size),
    'x-content-type': file.type || 'application/octet-stream',
    'x-vercel-blob-access': 'public',
  };

  let lastError: unknown;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    if (opts.signal?.aborted) break;
    try {
      const blob = await putBlobWithXhr({
        url: apiUrl,
        file,
        headers: { ...headers, 'x-api-blob-request-attempt': String(attempt - 1) },
        signal: opts.signal,
        onProgress: opts.onProgress,
      });
      return {
        path,
        url: blob.url,
        sizeBytes: file.size,
        sizeLabel: fmtBytes(file.size),
        sha256: await sha256Hex(file),
      };
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      logClient('cliente:uploads', 'warn', `Intento ${attempt} falló: ${file.name} — ${msg.slice(0, 200)}`, {
        path: blobPathname,
        attempt,
        error: msg.slice(0, 500),
      });
      if (isAbort(err) || opts.signal?.aborted || attempt === MAX_ATTEMPTS) break;
      // Solo reintentar errores de red/5xx; un 4xx no va a mejorar.
      const isHttp4xx = /Blob HTTP 4\d\d/.test(msg);
      if (isHttp4xx) break;
      // onAttempt recibe el número de reintento (1 = primer reintento);
      // uploadJobs lo registra en debug_logs y actualiza la barra.
      opts.onAttempt?.(attempt);
      await new Promise((r) => setTimeout(r, attempt === 1 ? 2000 : 5000));
    }
  }

  if (isAbort(lastError)) throw new DOMException('The user aborted the request.', 'AbortError');
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}
