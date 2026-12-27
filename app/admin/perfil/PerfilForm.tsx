'use client';

import { useState } from 'react';
import { Check } from 'lucide-react';
import { updateMyProfile } from './actions';

const inputCls =
  'w-full rounded-xl border border-space-border bg-space-deep px-3 py-2 text-sm text-bone outline-none focus:border-indigo-primary';

export function PerfilForm({
  firstName,
  lastName,
  fullName,
  jobTitle,
}: {
  firstName: string;
  lastName: string;
  fullName: string;
  jobTitle: string;
}) {
  const [first, setFirst] = useState(firstName);
  const [last, setLast] = useState(lastName);
  const [full, setFull] = useState(fullName);
  const [title, setTitle] = useState(jobTitle);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [err, setErr] = useState('');

  async function save() {
    setBusy(true);
    setErr('');
    const r = await updateMyProfile({
      first_name: first,
      last_name: last,
      full_name: full,
      job_title: title,
    });
    setBusy(false);
    if (r.ok) {
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } else setErr(r.error);
  }

  return (
    <div className="glass-card space-y-3 p-5">
      <h2 className="overline">Datos básicos</h2>
      <p className="text-xs text-muted">
        Entrophy usa esta información para saber con quién habla. El cargo aparece en certificados.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1">
          <span className="text-xs text-muted">Nombre</span>
          <input value={first} onChange={(e) => setFirst(e.target.value)} className={inputCls} />
        </label>
        <label className="space-y-1">
          <span className="text-xs text-muted">Apellido</span>
          <input value={last} onChange={(e) => setLast(e.target.value)} className={inputCls} />
        </label>
        <label className="space-y-1">
          <span className="text-xs text-muted">Nombre completo (opcional)</span>
          <input
            value={full}
            onChange={(e) => setFull(e.target.value)}
            placeholder="Se genera con nombre + apellido si lo dejas vacío"
            className={inputCls}
          />
        </label>
        <label className="space-y-1">
          <span className="text-xs text-muted">Cargo</span>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Ej. Administrador, Analista de Licencias"
            className={inputCls}
          />
        </label>
      </div>
      {err && <p className="text-xs text-red-300">{err}</p>}
      <button type="button" onClick={() => void save()} disabled={busy} className="btn btn-primary !min-h-0 !px-4 !py-2 !text-xs">
        <Check size={13} /> {saved ? 'Guardado' : 'Guardar datos'}
      </button>
    </div>
  );
}
