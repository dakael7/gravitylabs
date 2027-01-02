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
// Subida multipart (MPU): el PUT único se resetea en el edge de
// Vercel con archivos grandes (p. ej. APK de ~77 MB). Por encima de
// un bloque de 8 MB se usan partes de 8 MB como hace el SDK oficial
// (partSizeInBytes = 8 * 1024 * 1024, mínimo S3 de 5 MiB por parte
// no-final ya cubierto por el tamaño de bloque).
const MPU_PART_SIZE = 8 * 1024 * 1024;
const MPU_THRESHOLD = MPU_PART_SIZE;
const MPU_MAX_PART_ATTEMPTS = 2;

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
// `multipart` debe coincidir con el modo de subida elegido: el token
// queda limitado a la operación PUT simple o al flujo MPU.
async function requestClientToken(
  pathname: string,
  signal?: AbortSignal,
  multipart = false,
): Promise<string> {
  const res = await fetch('/api/blob-upload', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      type: 'blob.generate-client-token',
      payload: { pathname, clientPayload: null, multipart },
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

// ---------------------------------------------------------------
// SUBIDA MULTIPART (MPU) — protocolo replicado de @vercel/blob
// createMultipartUpload → uploadPart (×N) → completeMultipartUpload.
// Cada llamada es un POST a /mpu con cabeceras x-mpu-*; el token de
// cliente autoriza todo el flujo. Las partes se suben en secuencia
// (uploads admin ocasionales): el progreso se agrega por parte.
// ---------------------------------------------------------------

interface MpuContext {
  apiUrl: string;
  headers: Record<string, string>;
  signal?: AbortSignal;
}

// POST genérico a /mpu con XHR (permite body Blob y progreso de
// subida por parte). Devuelve el JSON parseado o lanza Error con
// el detalle del servidor.
function mpuRequest(args: {
  ctx: MpuContext;
  action: 'create' | 'upload' | 'complete';
  key?: string;
  uploadId?: string;
  partNumber?: number;
  body?: Blob | string | null;
  onUpload?: (loaded: number) => void;
}): Promise<Record<string, unknown>> {
  const { ctx, action, key, uploadId, partNumber, body, onUpload } = args;
  const headers: Record<string, string> = {
    ...ctx.headers,
    'x-mpu-action': action,
  };
  if (key !== undefined) headers['x-mpu-key'] = encodeURIComponent(key);
  if (uploadId !== undefined) headers['x-mpu-upload-id'] = uploadId;
  if (partNumber !== undefined) headers['x-mpu-part-number'] = String(partNumber);
  // x-content-length real por request (Blob.size o bytes del JSON);
  // el edge de Vercel lo exige en uploads con cuerpo.
  if (body instanceof Blob) {
    headers['x-content-length'] = String(body.size);
  } else if (typeof body === 'string') {
    headers['content-type'] = 'application/json';
    headers['x-content-length'] = String(new Blob([body]).size);
  }
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', ctx.apiUrl);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    if (onUpload) {
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) onUpload(e.loaded);
      };
    }
    xhr.onload = () => {
      let data: Record<string, unknown> | null = null;
      try {
        data = JSON.parse(xhr.responseText);
      } catch {}
      if (xhr.status >= 200 && xhr.status < 300 && data) {
        resolve(data);
        return;
      }
      const detail =
        (data?.error as { message?: string } | undefined)?.message ??
        (data?.message as string | undefined) ??
        xhr.responseText.slice(0, 300);
      reject(new Error(`Blob MPU ${action} HTTP ${xhr.status}: ${detail}`));
    };
    xhr.onerror = () => reject(new Error(`Error de red en MPU ${action}`));
    xhr.ontimeout = () => reject(new Error(`Tiempo de espera agotado en MPU ${action}`));
    xhr.onabort = () => reject(new DOMException('The user aborted the request.', 'AbortError'));
    if (ctx.signal) {
      if (ctx.signal.aborted) {
        xhr.abort();
        return;
      }
      ctx.signal.addEventListener('abort', () => xhr.abort(), { once: true });
    }
    xhr.send(body ?? null);
  });
}

// Sube el archivo completo por partes de 8 MB y devuelve el resultado
// final del blob (misma forma que el PUT simple).
async function putBlobMultipart(args: {
  file: File;
  blobPathname: string;
  clientToken: string;
  storeId: string;
  contentType: string;
  signal?: AbortSignal;
  onProgress?: (pct: number) => void;
  onAttempt?: (attempt: number) => void;
}): Promise<BlobPutResult> {
  const { file, blobPathname, clientToken, storeId, contentType, signal, onProgress, onAttempt } = args;
  const apiUrl = `${BLOB_API_URL}/mpu?${new URLSearchParams({ pathname: blobPathname }).toString()}`;
  const baseHeaders: Record<string, string> = {
    authorization: `Bearer ${clientToken}`,
    'x-vercel-blob-store-id': storeId,
    'x-api-version': BLOB_API_VERSION,
    'x-content-type': contentType,
    'x-vercel-blob-access': 'public',
  };
  const ctx: MpuContext = { apiUrl, headers: baseHeaders, signal };
  const reqId = () => `${storeId}:${Date.now()}:${Math.random().toString(16).slice(2)}`;

  // 1) Crear la sesión de subida multipart.
  const created = await mpuRequest({
    ctx,
    action: 'create',
    body: null,
  });
  const key = String(created.key ?? '');
  const uploadId = String(created.uploadId ?? '');
  if (!key || !uploadId) throw new Error('Respuesta MPU incompleta (sin key/uploadId)');

  // 2) Subir cada parte de 8 MB en secuencia con reintento por parte.
  //    El progreso global = bytes de partes completadas + cargado de
  //    la parte en curso.
  const totalParts = Math.max(1, Math.ceil(file.size / MPU_PART_SIZE));
  const parts: { partNumber: number; etag: string }[] = [];
  let completedBytes = 0;
  for (let partNumber = 1; partNumber <= totalParts; partNumber += 1) {
    if (signal?.aborted) throw new DOMException('The user aborted the request.', 'AbortError');
    const start = (partNumber - 1) * MPU_PART_SIZE;
    const blob = file.slice(start, Math.min(start + MPU_PART_SIZE, file.size));
    const doneBefore = completedBytes;
    let partResult: Record<string, unknown> | null = null;
    let lastErr: unknown;
    for (let attempt = 1; attempt <= MPU_MAX_PART_ATTEMPTS; attempt += 1) {
      try {
        partResult = await mpuRequest({
          ctx: {
            ...ctx,
            headers: {
              ...ctx.headers,
              'x-api-blob-request-id': reqId(),
              'x-api-blob-request-attempt': String(attempt - 1),
              'x-content-length': String(blob.size),
            },
          },
          action: 'upload',
          key,
          uploadId,
          partNumber,
          body: blob,
          onUpload: (loaded) => {
            const pct = Math.min(100, Math.round(((doneBefore + loaded) / file.size) * 100));
            onProgress?.(pct);
          },
        });
        break;
      } catch (err) {
        lastErr = err;
        if (isAbort(err) || signal?.aborted) break;
        const msg = err instanceof Error ? err.message : String(err);
        if (/HTTP 4\d\d/.test(msg)) break; // 4xx no mejora reintentando
        if (attempt < MPU_MAX_PART_ATTEMPTS) {
          onAttempt?.(attempt);
          logClient('cliente:uploads', 'warn', `Reintento parte ${partNumber}/${totalParts}: ${msg.slice(0, 160)}`, {
            path: blobPathname,
            part: partNumber,
          });
          await new Promise((r) => setTimeout(r, 1500));
        }
      }
    }
    if (!partResult) {
      throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
    }
    const etag = String(partResult.etag ?? '');
    if (!etag) throw new Error(`Parte ${partNumber} sin etag en la respuesta`);
    parts.push({ partNumber, etag });
    completedBytes += blob.size;
    onProgress?.(Math.min(100, Math.round((completedBytes / file.size) * 100)));
  }

  // 3) Completar la subida: el servidor consolida las partes.
  const completed = await mpuRequest({
    ctx: {
      ...ctx,
      headers: {
        ...ctx.headers,
        'x-api-blob-request-id': reqId(),
        'x-api-blob-request-attempt': '0',
      },
    },
    action: 'complete',
    key,
    uploadId,
    body: JSON.stringify(parts),
  });
  return completed as unknown as BlobPutResult;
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

  // Archivos grandes (>8 MB) usan subida multipart: el PUT único es
  // reseteado por el edge de Vercel antes de completar la respuesta.
  // El token se pide con multipart:true para autorizar el flujo MPU.
  const useMultipart = file.size > MPU_THRESHOLD;
  const clientToken = await requestClientToken(blobPathname, opts.signal, useMultipart);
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
      const blob = useMultipart
        ? await putBlobMultipart({
            file,
            blobPathname,
            clientToken,
            storeId,
            contentType: file.type || 'application/octet-stream',
            signal: opts.signal,
            onProgress: opts.onProgress,
            onAttempt: opts.onAttempt,
          })
        : await putBlobWithXhr({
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
      // Cubre tanto "Blob HTTP 4xx" (PUT) como "Blob MPU ... HTTP 4xx".
      const isHttp4xx = /HTTP 4\d\d/.test(msg);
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
