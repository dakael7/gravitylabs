'use client';

import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { PenLine } from 'lucide-react';
import { createClient } from '@/app/lib/supabase/client';
import { updateMyProfile } from '../actions';

const inputCls =
  'w-full rounded-xl border border-space-border bg-space-deep px-3 py-2 text-sm text-bone outline-none focus:border-indigo-primary';
const labelCls = 'flex flex-col gap-1 text-xs text-muted';

// Firma digital del operador (PNG cuadrado) que se estampa en las constancias PDF.
export function FirmaForm({
  signaturePath,
  jobTitle,
}: {
  signaturePath: string | null;
  jobTitle: string;
}) {
  const router = useRouter();
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [title, setTitle] = useState(jobTitle);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (!signaturePath) return;
    createClient()
      .storage.from('firmas')
      .createSignedUrl(signaturePath, 300)
      .then(({ data }) => setPreviewUrl(data?.signedUrl ?? null));
  }, [signaturePath]);

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type !== 'image/png') {
      setError('La firma debe ser un PNG.');
      return;
    }
    startTransition(async () => {
      setError(null);
      setMessage(null);
      try {
        const supabase = createClient();
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) throw new Error('Sesión expirada');

        const path = `${user.id}/signature.png`;
        const { error: upErr } = await supabase.storage
          .from('firmas')
          .upload(path, file, { upsert: true, contentType: 'image/png' });
        if (upErr) throw new Error(`No se pudo subir la firma: ${upErr.message}`);

        await updateMyProfile({ signature_path: path, job_title: title });
        setMessage('Firma guardada. Se usará en las constancias que apruebes.');
        router.refresh();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Error');
      }
    });
  }

  function onSaveTitle() {
    startTransition(async () => {
      try {
        await updateMyProfile({ job_title: title });
        setMessage('Cargo actualizado.');
        router.refresh();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Error');
      }
    });
  }

  return (
    <div className="glass-card p-5">
      <h2 className="overline mb-1 flex items-center gap-2">
        <PenLine size={14} /> Firma digital y cargo
      </h2>
      <p className="mb-4 text-sm text-muted">
        Sube tu firma en PNG (fondo transparente, proporción 1:1). Se colocará en las
        constancias PDF de las licencias que apruebes.
      </p>

      <div className="flex flex-wrap items-start gap-6">
        <div className="flex flex-col items-center gap-2">
          <div className="grid h-32 w-32 place-items-center overflow-hidden rounded-xl border border-space-border bg-white/5">
            {previewUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={previewUrl} alt="Tu firma" className="max-h-full max-w-full object-contain" />
            ) : (
              <span className="px-3 text-center text-[10px] text-muted">Sin firma</span>
            )}
          </div>
          <label className="btn btn-secondary !py-1.5 !text-xs">
            {pending ? 'Subiendo…' : signaturePath ? 'Reemplazar firma' : 'Subir firma PNG'}
            <input type="file" accept="image/png" className="hidden" onChange={onFile} disabled={pending} />
          </label>
        </div>

        <div className="min-w-56 flex-1 space-y-3">
          <label className={labelCls}>
            Cargo que aparece en el certificado
            <input
              className={inputCls}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Administrador de Licencias"
            />
          </label>
          <button type="button" className="btn btn-secondary !py-2 !text-xs" disabled={pending} onClick={onSaveTitle}>
            Guardar cargo
          </button>
        </div>
      </div>

      {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
      {message && <p className="mt-3 text-sm text-emerald-300">{message}</p>}
    </div>
  );
}
