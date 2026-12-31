'use client';

import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  FileUp,
  RotateCcw,
  Square,
  TriangleAlert,
  X,
} from 'lucide-react';
import {
  cancelUploadJob,
  dismissUploadJob,
  retryUploadJob,
  useUploadJobs,
  type UploadJob,
} from '../lib/uploadJobs';

function JobRow({ job }: { job: UploadJob }) {
  const [copied, setCopied] = useState(false);

  async function copyUrl() {
    if (!job.result?.url) return;
    try {
      await navigator.clipboard.writeText(job.result.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard no disponible
    }
  }

  const barColor =
    job.status === 'done'
      ? 'bg-emerald-400'
      : job.status === 'error'
        ? 'bg-red-400'
        : job.status === 'cancelled'
          ? 'bg-zinc-500'
          : 'bg-indigo-400';

  return (
    <div className="rounded-xl border border-space-border bg-space-deep/80 p-3">
      <div className="flex items-start gap-2.5">
        <span
          className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
            job.status === 'done'
              ? 'bg-emerald-500/15 text-emerald-300'
              : job.status === 'error'
                ? 'bg-red-500/15 text-red-300'
                : 'bg-indigo-500/15 text-indigo-300'
          }`}
        >
          {job.status === 'done' ? (
            <Check size={14} />
          ) : job.status === 'error' ? (
            <TriangleAlert size={14} />
          ) : (
            <FileUp size={14} />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-medium text-bone" title={job.fileName}>
            {job.fileName}
          </p>
          <p className="truncate text-[11px] text-muted">
            {job.detail || job.fileSizeLabel}
            {job.detail ? ` · ${job.fileSizeLabel}` : ''}
          </p>
          <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/10">
            <div
              className={`h-full rounded-full transition-[width] duration-300 ${barColor}`}
              style={{
                width: `${job.status === 'done' ? 100 : job.progress}%`,
              }}
            />
          </div>
          <p className="mt-1 text-[11px] text-muted">
            <StatusLine job={job} />
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {job.status === 'uploading' && (
            <button
              type="button"
              onClick={() => cancelUploadJob(job.id)}
              title="Detener subida"
              className="rounded-lg p-1.5 text-muted transition-colors hover:bg-white/10 hover:text-red-300"
            >
              <Square size={13} />
            </button>
          )}
          {(job.status === 'error' || job.status === 'cancelled') && (
            <button
              type="button"
              onClick={() => retryUploadJob(job.id)}
              title="Reintentar"
              className="rounded-lg p-1.5 text-muted transition-colors hover:bg-white/10 hover:text-bone"
            >
              <RotateCcw size={13} />
            </button>
          )}
          {job.status === 'done' && job.result?.url && (
            <button
              type="button"
              onClick={copyUrl}
              title={copied ? 'Copiado' : 'Copiar URL'}
              className="rounded-lg p-1.5 text-muted transition-colors hover:bg-white/10 hover:text-bone"
            >
              <Copy size={13} />
            </button>
          )}
          {job.status !== 'uploading' && (
            <button
              type="button"
              onClick={() => dismissUploadJob(job.id)}
              title="Quitar"
              className="rounded-lg p-1.5 text-muted transition-colors hover:bg-white/10 hover:text-bone"
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// Se monta solo mientras la subida está en 100%: si pasa >60s
// el servidor sigue procesando el archivo.
function AtHundred() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 60_000);
    return () => clearTimeout(t);
  }, []);
  return (
    <>
      {slow
        ? 'Servidor procesando… puede tardar un momento'
        : 'Subiendo… 100%'}
    </>
  );
}

function StatusLine({ job }: { job: UploadJob }) {
  if (job.status === 'done') return <>Listo</>;
  if (job.status === 'error') return <>{job.error ?? 'Error al subir'}</>;
  if (job.status === 'cancelled') return <>Cancelado</>;
  if (job.attempt > 0 && job.progress < 100) {
    return <>Reintentando… (intento {job.attempt + 1}) · {job.progress}%</>;
  }
  if (job.progress >= 100) return <AtHundred />;
  return <>Subiendo… {job.progress}%</>;
}

export function UploadJobsBar() {
  const jobs = useUploadJobs();
  if (jobs.length === 0) return null;

  const active = jobs.filter((j) => j.status === 'uploading').length;

  return (
    <div className="fixed bottom-20 left-4 z-40 w-[300px] max-w-[calc(100vw-2rem)] lg:bottom-4">
      <div className="glass-card space-y-2 p-3">
        <p className="overline px-1">
          Subidas{active > 0 ? ` · ${active} en curso` : ''}
        </p>
        <div className="max-h-64 space-y-2 overflow-y-auto">
          {jobs.map((j) => (
            <JobRow key={j.id} job={j} />
          ))}
        </div>
      </div>
    </div>
  );
}
