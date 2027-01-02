import {
  completeMultipartUpload,
  createMultipartUpload,
  uploadPart,
} from '@vercel/blob/client';
import { logClient } from '../lib/clientLog';

// ============================================================
// UPLOAD DIRECTO A VERCEL BLOB (cliente)
// Sube desde el navegador con progreso real. El token lo genera
// /api/blob-upload solo para operadores autenticados.
//
// Archivos <=8 MB: PUT único con XMLHttpRequest (Content-Length
// real, progreso nativo y cancelación).
//
// Archivos >8 MB: subida multipart (MPU) vía SDK oficial
// (@vercel/blob/client `upload` con multipart:true). El PUT único
// es reseteado por el edge de Vercel con archivos grandes (p. ej.
// APK de ~77 MB); el SDK divide en partes de 8 MB, las sube en
// paralelo, reintenta cada request y consolida con `complete`.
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
// Por encima de un bloque de 8 MB se usa MPU (igual que el umbral
// interno del SDK: partSizeInBytes = 8 * 1024 * 1024).
const MPU_PART_SIZE = 8 * 1024 * 1024;
const MPU_THRESHOLD = MPU_PART_SIZE;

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

// PUT directo a la API de Blob con XHR (Content-Length real).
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

// Subida grande: MPU orquestado con las primitivas oficiales del
// SDK (createMultipartUpload → uploadPart ×N → completeMultipartUpload).
// A diferencia de upload() monolítico, cada fase queda loggeada en
// debug_logs y hay un watchdog que aborta si no llega progreso en
// MPU_STALL_MS (el SDK reintenta errores de red en silencio hasta
// ~17 min, lo que dejaba la barra clavada en 0%).
const MPU_STALL_MS = 120_000;

async function putBlobMultipartSdk(args: {
  file: File;
  blobPathname: string;
  clientToken: string;
  contentType: string;
  signal?: AbortSignal;
  onProgress?: (pct: number) => void;
}): Promise<BlobPutResult> {
  const { file, blobPathname, clientToken, contentType, signal, onProgress } = args;

  // AbortController interno enlazado a la señal externa + watchdog:
  // si no hay progreso (ni fase completada) en MPU_STALL_MS se
  // aborta para que el error llegue a la UI en vez de colgar en 0%.
  const inner = new AbortController();
  const onOuterAbort = () => inner.abort();
  signal?.addEventListener('abort', onOuterAbort, { once: true });
  let lastEvent = Date.now();
  let stalled = false;
  const watchdog = setInterval(() => {
    if (Date.now() - lastEvent > MPU_STALL_MS) {
      stalled = true;
      inner.abort();
    }
  }, 15_000);
  const touch = () => {
    lastEvent = Date.now();
  };

  const base = {
    access: 'public' as const,
    token: clientToken,
    contentType,
    abortSignal: inner.signal,
  };

  try {
    // 1) Crear sesión MPU.
    logClient('cliente:uploads', 'info', `MPU create: ${blobPathname}`);
    touch();
    const { key, uploadId } = await createMultipartUpload(blobPathname, base);
    touch();
    logClient('cliente:uploads', 'info', `MPU create OK: ${blobPathname}`, { key, uploadId });

    // 2) Subir partes de 8 MB en secuencia. El progreso global
    //    agrega bytes de partes completadas + cargado por parte.
    const totalParts = Math.max(1, Math.ceil(file.size / MPU_PART_SIZE));
    const parts: { partNumber: number; etag: string }[] = [];
    const loadedPerPart = new Map<number, number>();
    let completedBytes = 0;
    const report = () => {
      touch();
      let loaded = completedBytes;
      for (const v of loadedPerPart.values()) loaded += v;
      onProgress?.(Math.min(100, Math.round((loaded / file.size) * 100)));
    };
    for (let partNumber = 1; partNumber <= totalParts; partNumber += 1) {
      if (inner.signal.aborted) break;
      const start = (partNumber - 1) * MPU_PART_SIZE;
      const blob = file.slice(start, Math.min(start + MPU_PART_SIZE, file.size));
      const res = await uploadPart(blobPathname, blob, {
        ...base,
        uploadId,
        key,
        partNumber,
        onUploadProgress: (p) => {
          loadedPerPart.set(partNumber, p.loaded);
          report();
        },
      });
      parts.push({ partNumber, etag: res.etag });
      completedBytes += blob.size;
      loadedPerPart.delete(partNumber);
      report();
      logClient('cliente:uploads', 'info', `MPU parte ${partNumber}/${totalParts} OK`, {
        path: blobPathname,
        part: partNumber,
      });
    }
    if (inner.signal.aborted) throw new Error('Subida MPU abortada');

    // 3) Completar: el servidor consolida las partes en el blob.
    touch();
    logClient('cliente:uploads', 'info', `MPU complete: ${blobPathname}`, { parts: parts.length });
    const result = await completeMultipartUpload(blobPathname, parts, {
      ...base,
      uploadId,
      key,
    });
    touch();
    logClient('cliente:uploads', 'info', `MPU complete OK: ${blobPathname}`, { url: result.url });
    return result;
  } catch (err) {
    if (stalled) {
      throw new Error(
        'Subida MPU detenida: sin progreso durante 120 s (posible bloqueo de red o del edge de Vercel)',
      );
    }
    throw err;
  } finally {
    clearInterval(watchdog);
    signal?.removeEventListener('abort', onOuterAbort);
  }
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
  const contentType = file.type || 'application/octet-stream';

  // Archivos grandes (>8 MB) usan MPU del SDK: el PUT único es
  // reseteado por el edge de Vercel antes de completar la respuesta.
  const useMultipart = file.size > MPU_THRESHOLD;

  // Token para ambos flujos: PUT simple y MPU (las primitivas del
  // SDK reciben el client token directamente). `multipart` debe
  // coincidir con el modo elegido para que el token autorice MPU.
  const clientToken = await requestClientToken(blobPathname, opts.signal, useMultipart);
  // vercel_blob_client_<storeId>_<base64(firma.payload)>
  const storeId = clientToken.split('_')[3] ?? '';
  let apiUrl = '';
  const headers: Record<string, string> = {};
  if (!useMultipart) {
    apiUrl = `${BLOB_API_URL}/?${new URLSearchParams({ pathname: blobPathname }).toString()}`;
    Object.assign(headers, {
      authorization: `Bearer ${clientToken}`,
      'x-vercel-blob-store-id': storeId,
      'x-api-version': BLOB_API_VERSION,
      'x-api-blob-request-id': `${storeId}:${Date.now()}:${Math.random().toString(16).slice(2)}`,
      'x-content-length': String(file.size),
      'x-content-type': contentType,
      'x-vercel-blob-access': 'public',
    });
  }

  let lastError: unknown;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    if (opts.signal?.aborted) break;
    try {
      const blob = useMultipart
        ? await putBlobMultipartSdk({
            file,
            blobPathname,
            clientToken,
            contentType,
            signal: opts.signal,
            onProgress: opts.onProgress,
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
      // El SDK lanza BlobRequestAbortedError (no DOMException) al
      // abortar; si la señal está abortada siempre es cancelación.
      if (opts.signal?.aborted || attempt === MAX_ATTEMPTS) break;
      // Solo reintentar errores de red/5xx; un 4xx no va a mejorar.
      // "Blob HTTP 4xx" cubre el PUT XHR; los errores del SDK (MPU)
      // ya agotaron sus reintentos internos o son definitivos, así
      // que el bucle externo solo añade una segunda oportunidad.
      const isHttp4xx = /HTTP 4\d\d/.test(msg);
      if (isHttp4xx) break;
      // onAttempt recibe el número de reintento (1 = primer reintento);
      // uploadJobs lo registra en debug_logs y actualiza la barra.
      opts.onAttempt?.(attempt);
      await new Promise((r) => setTimeout(r, attempt === 1 ? 2000 : 5000));
    }
  }

  if (opts.signal?.aborted || isAbort(lastError)) {
    throw new DOMException('The user aborted the request.', 'AbortError');
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}
