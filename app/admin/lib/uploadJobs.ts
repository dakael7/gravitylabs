import { useSyncExternalStore } from 'react';
import {
  uploadToDescargasBucket,
  formatBytes,
  type UploadResult,
  type UploadScope,
} from '../descargas/uploadClient';
import { logClient } from './clientLog';

// ============================================================
// COLA DE SUBIDAS EN SEGUNDO PLANO
// Los uploads siguen aunque el usuario navegue o cierre el modal.
// La barra flotante (UploadJobsBar) muestra el estado de cada job.
// ============================================================

export type UploadJobStatus = 'uploading' | 'done' | 'error' | 'cancelled';

export interface UploadJob {
  id: string;
  fileName: string;
  detail: string;
  scope: UploadScope;
  appId: string;
  platform?: string;
  fileSizeLabel: string;
  progress: number;
  attempt: number;
  status: UploadJobStatus;
  error?: string;
  result?: UploadResult;
}

interface JobInternal {
  controller: AbortController;
  file: File;
  opts: {
    scope: UploadScope;
    appId: string;
    platform?: string;
    detail?: string;
    onProgress?: (pct: number) => void;
    onAttempt?: (attempt: number) => void;
  };
}

let jobs: UploadJob[] = [];
const internals = new Map<string, JobInternal>();
const listeners = new Set<() => void>();
let seq = 0;

function emit() {
  listeners.forEach((l) => l());
}

function setJob(id: string, patch: Partial<UploadJob>) {
  jobs = jobs.map((j) => (j.id === id ? { ...j, ...patch } : j));
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const getSnapshot = () => jobs;

export function useUploadJobs(): UploadJob[] {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

async function runJob(id: string): Promise<UploadResult> {
  const internal = internals.get(id);
  if (!internal) throw new Error('Trabajo de subida no encontrado');
  const { file, opts, controller } = internal;
  try {
    const result = await uploadToDescargasBucket(file, {
      scope: opts.scope,
      appId: opts.appId,
      platform: opts.platform,
      signal: controller.signal,
      onProgress: (pct) => {
        setJob(id, { progress: pct });
        opts.onProgress?.(pct);
      },
      onAttempt: (attempt) => {
        setJob(id, { attempt });
        opts.onAttempt?.(attempt);
        logClient('cliente:uploads', 'warn', `Reintento de subida #${attempt + 1}: ${file.name}`, {
          size: file.size,
          appId: opts.appId,
          platform: opts.platform,
        });
      },
    });
    setJob(id, { status: 'done', progress: 100, result });
    logClient('cliente:uploads', 'info', `Subida completada: ${file.name}`, {
      url: result.url,
      size: result.sizeBytes,
      sha256: result.sha256,
    });
    return result;
  } catch (err) {
    const cancelled = controller.signal.aborted;
    const message = err instanceof Error ? err.message : 'Error al subir';
    setJob(id, {
      status: cancelled ? 'cancelled' : 'error',
      error: cancelled ? undefined : message,
    });
    logClient(
      'cliente:uploads',
      cancelled ? 'warn' : 'error',
      cancelled ? `Subida cancelada: ${file.name}` : `Subida falló: ${file.name} — ${message}`,
      { size: file.size, appId: opts.appId, platform: opts.platform },
    );
    throw err;
  }
}

export function startUploadJob(input: {
  file: File;
  scope: UploadScope;
  appId: string;
  platform?: string;
  detail?: string;
  onProgress?: (pct: number) => void;
}): Promise<UploadResult> {
  const id = `up-${++seq}-${Date.now()}`;
  const controller = new AbortController();
  const { file } = input;
  const job: UploadJob = {
    id,
    fileName: file.name,
    detail: input.detail ?? '',
    scope: input.scope,
    appId: input.appId,
    platform: input.platform,
    fileSizeLabel: formatBytes(file.size),
    progress: 0,
    attempt: 0,
    status: 'uploading',
  };
  jobs = [...jobs, job];
  internals.set(id, { controller, file, opts: input });
  emit();
  logClient('cliente:uploads', 'info', `Subida iniciada: ${file.name}`, {
    size: file.size,
    scope: input.scope,
    appId: input.appId,
    platform: input.platform,
  });
  return runJob(id);
}

export function retryUploadJob(id: string) {
  const internal = internals.get(id);
  if (!internal) return;
  internal.controller = new AbortController();
  setJob(id, { status: 'uploading', progress: 0, attempt: 0, error: undefined, result: undefined });
  runJob(id).catch(() => {
    // El estado de error ya quedó reflejado en el job.
  });
}

export function cancelUploadJob(id: string) {
  internals.get(id)?.controller.abort();
}

export function dismissUploadJob(id: string) {
  jobs = jobs.filter((j) => j.id !== id);
  internals.delete(id);
  emit();
}
