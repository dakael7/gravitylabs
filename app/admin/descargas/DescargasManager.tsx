'use client';

import { useMemo, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  Check,
  Download,
  MonitorSmartphone,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  deleteRelease,
  setAppVisibility,
  setDefaultRelease,
  setReleaseActive,
  upsertApp,
  upsertRelease,
  upsertSuite,
} from './actions';
import { startUploadJob, useUploadJobs } from '../lib/uploadJobs';
import {
  DOWNLOAD_PLATFORMS,
  type AppStatus,
  type AppVisibility,
  type DownloadApp,
  type DownloadPlatform,
  type DownloadRelease,
  type DownloadSuite,
} from './types';

const inputCls =
  'w-full rounded-xl border border-space-border bg-space-deep px-3 py-2 text-sm text-bone outline-none focus:border-indigo-primary';
const labelCls = 'flex flex-col gap-1 text-xs text-muted';

const VISIBILITY_LABELS: Record<AppVisibility, string> = {
  draft: 'Borrador',
  published: 'Publicada',
  archived: 'Archivada',
};
const VISIBILITY_STYLES: Record<AppVisibility, string> = {
  draft: 'border-zinc-400/30 bg-zinc-500/15 text-zinc-300',
  published: 'border-emerald-400/30 bg-emerald-500/15 text-emerald-300',
  archived: 'border-zinc-500/30 bg-zinc-800/40 text-zinc-500',
};
const STATUS_LABELS: Record<AppStatus, string> = {
  available: 'Disponible',
  beta: 'Beta',
  coming: 'Próximamente',
  lts: 'LTS',
};
const CHANNELS = [
  'Descarga directa',
  'Tienda',
  'App Store',
  'TestFlight',
  'Google Play',
  'PWA / Web',
];

// ============================================================
// HELPERS
// ============================================================

function slugify(s: string) {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function releasesFor(releases: DownloadRelease[], appId: string, platform: DownloadPlatform) {
  return releases
    .filter((r) => r.app_id === appId && r.platform === platform)
    .sort((a, b) => Number(b.is_default) - Number(a.is_default) || a.sort_order - b.sort_order);
}

// ============================================================
// COMPONENTE PRINCIPAL
// ============================================================

export function DescargasManager({
  suites: initialSuites,
  apps: initialApps,
  releases: initialReleases,
}: {
  suites: DownloadSuite[];
  apps: DownloadApp[];
  releases: DownloadRelease[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [search, setSearch] = useState('');
  const [suiteFilter, setSuiteFilter] = useState('all');
  const [editingApp, setEditingApp] = useState<DownloadApp | 'new' | null>(null);
  const [showNewSuite, setShowNewSuite] = useState(false);

  const suites = initialSuites;
  const apps = initialApps;
  const releases = initialReleases;

  const suiteName = (id: string) => suites.find((s) => s.id === id)?.name ?? '—';

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return apps.filter((a) => {
      if (suiteFilter !== 'all' && a.suite_id !== suiteFilter) return false;
      if (!q) return true;
      return (
        a.name.toLowerCase().includes(q) ||
        a.slug.toLowerCase().includes(q) ||
        a.tagline.toLowerCase().includes(q)
      );
    });
  }, [apps, search, suiteFilter]);

  function flashSaved() {
    setSaved(true);
    setTimeout(() => setSaved(false), 2200);
  }

  function run(fn: () => Promise<unknown>) {
    setError(null);
    startTransition(async () => {
      try {
        await fn();
        router.refresh();
        flashSaved();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Error inesperado');
      }
    });
  }

  function changeVisibility(app: DownloadApp, v: AppVisibility) {
    run(() => setAppVisibility(app.id, v));
  }

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search
            size={14}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-muted"
            aria-hidden="true"
          />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar aplicación…"
            className={`${inputCls} !pl-8`}
          />
        </div>
        <select
          value={suiteFilter}
          onChange={(e) => setSuiteFilter(e.target.value)}
          className={`${inputCls} !w-auto`}
          aria-label="Filtrar por suite"
        >
          <option value="all">Todas las suites</option>
          {suites.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="btn btn-secondary !py-2 !text-xs"
          onClick={() => setShowNewSuite((v) => !v)}
        >
          <Plus size={14} /> Nueva suite
        </button>
        <button
          type="button"
          className="btn btn-primary !py-2 !text-xs"
          onClick={() => {
            setError(null);
            setEditingApp('new');
          }}
        >
          <Plus size={14} /> Nueva aplicación
        </button>
        {saved && (
          <span className="flex items-center gap-1 text-xs text-emerald-300">
            <Check size={13} /> Guardado
          </span>
        )}
      </div>

      {error && (
        <p className="rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
          {error}
        </p>
      )}

      {/* Creación rápida de suite */}
      {showNewSuite && (
        <NewSuiteForm
          pending={pending}
          onCancel={() => setShowNewSuite(false)}
          onSubmit={(name, tagline) =>
            run(async () => {
              await upsertSuite({ name, tagline });
              setShowNewSuite(false);
            })
          }
        />
      )}

      {/* Lista de apps */}
      <div className="glass-card overflow-x-auto">
        <table className="w-full min-w-[860px] text-sm">
          <thead>
            <tr className="border-b border-space-border text-left text-xs uppercase tracking-wider text-muted">
              <th className="px-4 py-3">Aplicación</th>
              <th className="px-4 py-3">Suite</th>
              <th className="px-4 py-3">Categoría</th>
              <th className="px-4 py-3">Estado</th>
              <th className="px-4 py-3">Plataformas</th>
              <th className="px-4 py-3">Visibilidad</th>
              <th className="px-4 py-3 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-muted">
                  Sin aplicaciones. Crea la primera con «Nueva aplicación».
                </td>
              </tr>
            )}
            {filtered.map((app) => {
              const activePlatforms = DOWNLOAD_PLATFORMS.filter((p) =>
                releasesFor(releases, app.id, p.id).some((r) => r.is_active),
              );
              return (
                <tr key={app.id} className="border-b border-space-border/50 last:border-0">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      {app.icon_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={app.icon_url}
                          alt=""
                          className="h-9 w-9 rounded-lg object-contain bg-white/5"
                        />
                      ) : (
                        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/5">
                          <Download size={15} className="text-indigo-bright" />
                        </span>
                      )}
                      <div>
                        <p className="font-medium text-bone">{app.name}</p>
                        <p className="font-mono text-[11px] text-muted">{app.slug}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-muted">{suiteName(app.suite_id)}</td>
                  <td className="px-4 py-3 text-muted">{app.category || '—'}</td>
                  <td className="px-4 py-3">
                    <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-xs text-bone">
                      {STATUS_LABELS[app.status]}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {activePlatforms.length === 0 && (
                        <span className="text-xs text-muted">Sin builds</span>
                      )}
                      {activePlatforms.map((p) => (
                        <span
                          key={p.id}
                          className="rounded border border-indigo-400/25 bg-indigo-500/10 px-1.5 py-0.5 text-[10px] font-medium text-indigo-200"
                        >
                          {p.label}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <select
                      value={app.visibility}
                      disabled={pending}
                      onChange={(e) =>
                        changeVisibility(app, e.target.value as AppVisibility)
                      }
                      className={`rounded-lg border px-2 py-1 text-xs font-medium outline-none ${VISIBILITY_STYLES[app.visibility]}`}
                      aria-label={`Visibilidad de ${app.name}`}
                    >
                      {(Object.keys(VISIBILITY_LABELS) as AppVisibility[]).map((v) => (
                        <option key={v} value={v} className="bg-space-deep text-bone">
                          {VISIBILITY_LABELS[v]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      className="btn btn-secondary !px-2.5 !py-1 !text-xs"
                      onClick={() => {
                        setError(null);
                        setEditingApp(app);
                      }}
                    >
                      <Pencil size={12} /> Editar
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Editor de app (datos + plataformas/builds) */}
      {editingApp && (
        <AppEditorModal
          app={editingApp === 'new' ? null : editingApp}
          suites={suites}
          releases={releases}
          pending={pending}
          onClose={() => setEditingApp(null)}
          run={run}
        />
      )}
    </div>
  );
}

// ============================================================
// FORMULARIO RÁPIDO DE SUITE
// ============================================================

function NewSuiteForm({
  pending,
  onCancel,
  onSubmit,
}: {
  pending: boolean;
  onCancel: () => void;
  onSubmit: (name: string, tagline: string) => void;
}) {
  return (
    <form
      className="glass-card flex flex-wrap items-end gap-3 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        onSubmit(String(fd.get('name') ?? ''), String(fd.get('tagline') ?? ''));
      }}
    >
      <label className={`${labelCls} flex-1 min-w-[180px]`}>
        Nombre de la suite *
        <input name="name" required className={inputCls} placeholder="VELVET" />
      </label>
      <label className={`${labelCls} flex-[2] min-w-[220px]`}>
        Descripción
        <input
          name="tagline"
          className={inputCls}
          placeholder="Suite de herramientas para tu negocio."
        />
      </label>
      <button type="submit" disabled={pending} className="btn btn-primary !py-2 !text-xs">
        Crear suite
      </button>
      <button type="button" onClick={onCancel} className="btn btn-secondary !py-2 !text-xs">
        Cancelar
      </button>
    </form>
  );
}

// ============================================================
// EDITOR DE APLICACIÓN + PLATAFORMAS / BUILDS
// ============================================================

function AppEditorModal({
  app,
  suites,
  releases,
  pending,
  onClose,
  run,
}: {
  app: DownloadApp | null;
  suites: DownloadSuite[];
  releases: DownloadRelease[];
  pending: boolean;
  onClose: () => void;
  run: (fn: () => Promise<unknown>) => void;
}) {
  const isNew = app === null;
  const [tab, setTab] = useState<DownloadPlatform>('windows');
  const [newSuite, setNewSuite] = useState(false);
  const [suiteName, setSuiteName] = useState('');
  const [suiteTagline, setSuiteTagline] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [slug, setSlug] = useState(app?.slug ?? '');
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadDone, setUploadDone] = useState(false);

  const appId = app?.id ?? 'new';
  const appReleases = releases.filter((r) => r.app_id === appId);

  function platformEnabled(p: DownloadPlatform) {
    return appReleases.some((r) => r.platform === p && r.is_active);
  }

  function togglePlatform(p: DownloadPlatform, enabled: boolean) {
    const rels = appReleases.filter((r) => r.platform === p);
    if (rels.length === 0) return;
    run(async () => {
      for (const r of rels) {
        await setReleaseActive(r.id, enabled);
      }
    });
  }

  async function handleIconFile(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    setUploadPct(0);
    setUploadError(null);
    setUploadDone(false);
    try {
      const res = await startUploadJob({
        file,
        scope: 'icon',
        appId,
        detail: `${app?.name ?? 'Nueva app'} · ícono`,
        onProgress: setUploadPct,
      });
      const input = document.querySelector<HTMLInputElement>('#app-icon-url');
      if (input) input.value = res.url;
      setUploadDone(true);
    } catch (err) {
      setUploadError(
        err instanceof DOMException && err.name === 'AbortError'
          ? 'Subida cancelada'
          : err instanceof Error
            ? err.message
            : 'Error al subir',
      );
    } finally {
      setUploading(false);
    }
  }

  function submitApp(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    run(async () => {
      let suiteId = String(fd.get('suite_id') ?? '');
      if (newSuite) {
        const id = await upsertSuite({
          name: suiteName.trim(),
          tagline: suiteTagline.trim(),
        });
        if (id) suiteId = id;
      }
      await upsertApp({
        id: app?.id,
        suite_id: suiteId,
        name: String(fd.get('name') ?? ''),
        slug: slug || slugify(String(fd.get('name') ?? '')),
        tagline: String(fd.get('tagline') ?? ''),
        category: String(fd.get('category') ?? ''),
        icon_url: String(fd.get('icon_url') ?? '') || null,
        logo_url: String(fd.get('logo_url') ?? '') || null,
        status: String(fd.get('status') ?? 'available') as AppStatus,
        visibility: String(fd.get('visibility') ?? 'draft') as AppVisibility,
        sort_order: Number(fd.get('sort_order') ?? 0) || 0,
      });
      onClose();
    });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <div
        className="glass-card flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-space-border px-6 py-4">
          <div>
            <h2 className="font-display text-lg font-bold text-bone">
              {isNew ? 'Nueva aplicación' : `Editar ${app.name}`}
            </h2>
            <p className="text-xs text-muted">
              Los cambios se publican en el modal de descargas de la landing.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="rounded-lg p-2 text-muted hover:bg-white/10 hover:text-bone"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          {/* Datos básicos */}
          <form id="app-form" onSubmit={submitApp} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className={labelCls}>
              Nombre *
              <input
                name="name"
                required
                defaultValue={app?.name ?? ''}
                className={inputCls}
                onChange={(e) => {
                  if (!slugTouched) setSlug(slugify(e.target.value));
                }}
              />
            </label>
            <label className={labelCls}>
              Slug * <span className="normal-case">(único, ej. fleet-control)</span>
              <input
                name="slug"
                required
                value={slug}
                onChange={(e) => {
                  setSlugTouched(true);
                  setSlug(e.target.value);
                }}
                pattern="[a-z0-9-]+"
                className={`${inputCls} font-mono`}
              />
            </label>
            <label className={`${labelCls} sm:col-span-2`}>
              Descripción corta (1 línea)
              <input
                name="tagline"
                defaultValue={app?.tagline ?? ''}
                className={inputCls}
                placeholder="Controla todos tus dispositivos del ecosistema."
              />
            </label>
            <label className={labelCls}>
              Categoría
              <input name="category" defaultValue={app?.category ?? ''} className={inputCls} placeholder="Gestión" />
            </label>
            <label className={labelCls}>
              Estado
              <select name="status" defaultValue={app?.status ?? 'available'} className={inputCls}>
                {(Object.keys(STATUS_LABELS) as AppStatus[]).map((s) => (
                  <option key={s} value={s}>{STATUS_LABELS[s]}</option>
                ))}
              </select>
            </label>
            <label className={labelCls}>
              Visibilidad
              <select name="visibility" defaultValue={app?.visibility ?? 'draft'} className={inputCls}>
                {(Object.keys(VISIBILITY_LABELS) as AppVisibility[]).map((v) => (
                  <option key={v} value={v}>{VISIBILITY_LABELS[v]}</option>
                ))}
              </select>
            </label>
            <label className={labelCls}>
              Orden
              <input name="sort_order" type="number" defaultValue={app?.sort_order ?? 0} className={inputCls} />
            </label>

            {/* Suite */}
            <div className="sm:col-span-2">
              <span className="text-xs text-muted">Suite / ecosistema</span>
              {newSuite ? (
                <div className="mt-1 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    value={suiteName}
                    onChange={(e) => setSuiteName(e.target.value)}
                    placeholder="Nombre (ej. GRAVITY)"
                    className={inputCls}
                  />
                  <input
                    value={suiteTagline}
                    onChange={(e) => setSuiteTagline(e.target.value)}
                    placeholder="Descripción de la suite"
                    className={inputCls}
                  />
                  <button
                    type="button"
                    className="btn btn-secondary !py-1.5 !text-xs sm:col-span-2"
                    onClick={() => setNewSuite(false)}
                  >
                    Usar suite existente
                  </button>
                </div>
              ) : (
                <div className="mt-1 flex gap-2">
                  <select name="suite_id" required defaultValue={app?.suite_id ?? ''} className={inputCls}>
                    <option value="" disabled>Selecciona…</option>
                    {suites.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn btn-secondary !px-3 !text-xs whitespace-nowrap"
                    onClick={() => setNewSuite(true)}
                  >
                    + Nueva
                  </button>
                </div>
              )}
            </div>

            <label className={labelCls}>
              URL del ícono (cuadrado)
              <div className="flex gap-2">
                <input id="app-icon-url" name="icon_url" defaultValue={app?.icon_url ?? ''} className={`${inputCls} font-mono`} placeholder="/brand/icon.png" />
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileRef.current?.click()}
                  className="btn btn-secondary !px-3 !text-xs whitespace-nowrap"
                >
                  <Upload size={13} /> {uploading ? '…' : 'Subir'}
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleIconFile(e.target.files?.[0])}
                />
              </div>
              {uploading && (
                <span className="mt-1 flex items-center gap-2 text-[11px] text-muted">
                  <span className="h-1 w-24 overflow-hidden rounded-full bg-white/10">
                    <span
                      className="block h-full rounded-full bg-indigo-400 transition-[width] duration-200"
                      style={{ width: `${uploadPct}%` }}
                    />
                  </span>
                  {uploadPct}%
                </span>
              )}
              {!uploading && uploadDone && (
                <span className="mt-1 flex items-center gap-1 text-[11px] text-emerald-300">
                  <Check size={12} /> Ícono subido
                </span>
              )}
              {uploadError && (
                <span className="mt-1 block text-[11px] text-red-300">{uploadError}</span>
              )}
            </label>
            <label className={labelCls}>
              URL del logo completo
              <input name="logo_url" defaultValue={app?.logo_url ?? ''} className={`${inputCls} font-mono`} placeholder="/brand/logo-color.png" />
            </label>
          </form>

          {/* Plataformas y builds — solo en edición */}
          {!isNew && (
            <div className="mt-6 border-t border-space-border pt-5">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="font-display text-sm font-bold text-bone">
                  Plataformas y versiones
                </h3>
                <p className="text-[11px] text-muted">
                  Activa/desactiva cada SO y marca la versión por defecto.
                </p>
              </div>
              <div className="flex gap-1 overflow-x-auto border-b border-space-border" role="tablist">
                {DOWNLOAD_PLATFORMS.map((p) => {
                  const active = tab === p.id;
                  const enabled = platformEnabled(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setTab(p.id)}
                      className={`flex items-center gap-1.5 whitespace-nowrap px-3 py-2 text-xs font-medium transition-colors ${
                        active ? 'text-bone' : 'text-muted hover:text-bone'
                      }`}
                    >
                      <MonitorSmartphone size={13} />
                      {p.label}
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          enabled ? 'bg-emerald-400' : 'bg-zinc-600'
                        }`}
                        title={enabled ? 'Visible en el modal' : 'Sin builds activos'}
                      />
                    </button>
                  );
                })}
              </div>
              <PlatformPanel
                appId={app.id}
                platform={tab}
                releases={appReleases.filter((r) => r.platform === tab)}
                pending={pending}
                run={run}
                onTogglePlatform={(enabled) => togglePlatform(tab, enabled)}
              />
            </div>
          )}
          {isNew && (
            <p className="mt-4 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs text-muted">
              Guarda la aplicación primero para poder gestionar sus plataformas y builds.
            </p>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-space-border px-6 py-4">
          <button type="button" onClick={onClose} className="btn btn-secondary">
            Cancelar
          </button>
          <button type="submit" form="app-form" disabled={pending} className="btn btn-primary">
            {pending ? 'Guardando…' : isNew ? 'Crear aplicación' : 'Guardar cambios'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// PANEL DE PLATAFORMA: interruptor + historial de versiones
// ============================================================

function PlatformPanel({
  appId,
  platform,
  releases,
  pending,
  run,
  onTogglePlatform,
}: {
  appId: string;
  platform: DownloadPlatform;
  releases: DownloadRelease[];
  pending: boolean;
  run: (fn: () => Promise<unknown>) => void;
  onTogglePlatform: (enabled: boolean) => void;
}) {
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<DownloadRelease | null>(null);
  const enabled = releases.some((r) => r.is_active);

  return (
    <div className="mt-3 space-y-3">
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-sm text-bone">
          <input
            type="checkbox"
            checked={enabled}
            disabled={pending || releases.length === 0}
            onChange={(e) => onTogglePlatform(e.target.checked)}
            className="h-4 w-4 accent-indigo-500"
          />
          Visible en el modal público
          {releases.length === 0 && (
            <span className="text-xs text-muted">(añade una versión primero)</span>
          )}
        </label>
        <button
          type="button"
          className="btn btn-secondary !px-2.5 !py-1 !text-xs"
          onClick={() => {
            setEditing(null);
            setShowForm((v) => !v);
          }}
        >
          <Plus size={12} /> Nueva versión
        </button>
      </div>

      {/* Historial de versiones */}
      {releases.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-space-border">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-space-border text-left text-[10px] uppercase tracking-wider text-muted">
                <th className="px-3 py-2">Versión</th>
                <th className="px-3 py-2">Formato</th>
                <th className="px-3 py-2">Canal</th>
                <th className="px-3 py-2">Tamaño</th>
                <th className="px-3 py-2">Fecha</th>
                <th className="px-3 py-2">Estado</th>
                <th className="px-3 py-2 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {releases.map((r) => (
                <tr key={r.id} className="border-b border-space-border/40 last:border-0">
                  <td className="px-3 py-2 font-mono text-xs text-bone">
                    v{r.version || '—'} {r.label && <span className="text-muted">· {r.label}</span>}
                  </td>
                  <td className="px-3 py-2 text-xs text-muted">{r.format || '—'}</td>
                  <td className="px-3 py-2 text-xs text-muted">{r.channel}</td>
                  <td className="px-3 py-2 font-mono text-xs text-muted">{r.size_label ?? '—'}</td>
                  <td className="px-3 py-2 text-xs text-muted">
                    {r.published_at
                      ? new Date(r.published_at).toLocaleDateString('es-VE')
                      : '—'}
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex gap-1">
                      {r.is_default && (
                        <span className="rounded border border-indigo-400/30 bg-indigo-500/15 px-1.5 py-0.5 text-[10px] text-indigo-200">
                          Por defecto
                        </span>
                      )}
                      <span
                        className={`rounded border px-1.5 py-0.5 text-[10px] ${
                          r.is_active
                            ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-300'
                            : 'border-zinc-500/30 bg-zinc-800/40 text-zinc-500'
                        }`}
                      >
                        {r.is_active ? 'Activa' : 'Inactiva'}
                      </span>
                    </div>
                  </td>
                  <td className="px-3 py-2 text-right">
                    <div className="flex justify-end gap-1">
                      {!r.is_default && r.is_active && (
                        <button
                          type="button"
                          title="Marcar como versión por defecto"
                          className="rounded p-1.5 text-muted hover:bg-white/10 hover:text-bone"
                          onClick={() => run(() => setDefaultRelease(appId, platform, r.id))}
                        >
                          <Check size={13} />
                        </button>
                      )}
                      <button
                        type="button"
                        title="Editar"
                        className="rounded p-1.5 text-muted hover:bg-white/10 hover:text-bone"
                        onClick={() => {
                          setEditing(r);
                          setShowForm(true);
                        }}
                      >
                        <Pencil size={13} />
                      </button>
                      <button
                        type="button"
                        title="Eliminar"
                        className="rounded p-1.5 text-muted hover:bg-red-500/15 hover:text-red-300"
                        onClick={() => {
                          if (confirm(`¿Eliminar la versión v${r.version || ''}?`)) {
                            run(() => deleteRelease(r.id));
                          }
                        }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Formulario de versión */}
      {showForm && (
        <ReleaseForm
          key={editing?.id ?? 'new'}
          appId={appId}
          platform={platform}
          release={editing}
          pending={pending}
          onCancel={() => {
            setShowForm(false);
            setEditing(null);
          }}
          run={run}
        />
      )}
    </div>
  );
}

// ============================================================
// FORMULARIO DE VERSIÓN / BUILD
// ============================================================

function ReleaseForm({
  appId,
  platform,
  release,
  pending,
  onCancel,
  run,
}: {
  appId: string;
  platform: DownloadPlatform;
  release: DownloadRelease | null;
  pending: boolean;
  onCancel: () => void;
  run: (fn: () => Promise<unknown>) => void;
}) {
  const isNew = release === null;
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const jobs = useUploadJobs();
  // Si una subida de esta app+plataforma terminó en segundo plano
  // (ej. el usuario navegó fuera y volvió), usar su resultado.
  const bgDone = [...jobs]
    .reverse()
    .find(
      (j) =>
        j.status === 'done' &&
        j.scope === 'release' &&
        j.appId === appId &&
        j.platform === platform &&
        j.result,
    )?.result;
  const [fileUrl, setFileUrl] = useState(() => bgDone?.url ?? release?.file_url ?? '');
  const [sizeLabel, setSizeLabel] = useState(() => bgDone?.sizeLabel ?? release?.size_label ?? '');
  const [sizeBytes, setSizeBytes] = useState<number | null>(
    () => bgDone?.sizeBytes ?? release?.size_bytes ?? null,
  );
  const [checksum, setChecksum] = useState(() => bgDone?.sha256 ?? release?.checksum ?? '');
  const [uploadDone, setUploadDone] = useState(() => Boolean(bgDone));
  const [external, setExternal] = useState(release?.external ?? false);

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    setUploadPct(0);
    setUploadError(null);
    setUploadDone(false);
    try {
      const res = await startUploadJob({
        file,
        scope: 'release',
        appId,
        platform,
        detail: DOWNLOAD_PLATFORMS.find((p) => p.id === platform)?.label ?? platform,
        onProgress: setUploadPct,
      });
      setFileUrl(res.url);
      setSizeLabel(res.sizeLabel);
      setSizeBytes(res.sizeBytes);
      setChecksum(res.sha256);
      setExternal(false);
      setUploadDone(true);
    } catch (err) {
      setUploadError(
        err instanceof DOMException && err.name === 'AbortError'
          ? 'Subida cancelada'
          : err instanceof Error
            ? err.message
            : 'Error al subir el archivo',
      );
    } finally {
      setUploading(false);
    }
  }

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    run(async () => {
      await upsertRelease({
        id: release?.id,
        app_id: appId,
        platform,
        label: String(fd.get('label') ?? ''),
        format: String(fd.get('format') ?? ''),
        version: String(fd.get('version') ?? ''),
        channel: String(fd.get('channel') ?? 'Descarga directa'),
        file_url: fileUrl || null,
        external,
        button_label: String(fd.get('button_label') ?? '') || 'Descargar',
        size_label: sizeLabel || null,
        size_bytes: sizeBytes,
        checksum: checksum || null,
        notes: String(fd.get('notes') ?? '') || null,
        requirements: String(fd.get('requirements') ?? '') || null,
        network: String(fd.get('network') ?? '') || null,
        hardware: String(fd.get('hardware') ?? '') || null,
        signed: fd.get('signed') === 'on',
        is_active: fd.get('is_active') === 'on',
        is_default: fd.get('is_default') === 'on',
        sort_order: Number(fd.get('sort_order') ?? 0) || 0,
      });
      onCancel();
    });
  }

  return (
    <form
      onSubmit={submit}
      className="space-y-3 rounded-xl border border-space-border bg-space-deep/60 p-4"
    >
      <p className="text-xs font-semibold uppercase tracking-wider text-muted">
        {isNew ? 'Nueva versión' : `Editar v${release.version || ''}`} —{' '}
        {DOWNLOAD_PLATFORMS.find((p) => p.id === platform)?.label}
      </p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <label className={labelCls}>
          Versión *
          <input name="version" required defaultValue={release?.version ?? ''} placeholder="1.0.0" className={`${inputCls} font-mono`} />
        </label>
        <label className={labelCls}>
          Etiqueta
          <input name="label" defaultValue={release?.label ?? ''} placeholder="EXE, APK, x64…" className={inputCls} />
        </label>
        <label className={labelCls}>
          Formato
          <input name="format" defaultValue={release?.format ?? ''} placeholder="EXE · x64" className={inputCls} />
        </label>
        <label className={labelCls}>
          Canal
          <select name="channel" defaultValue={release?.channel ?? 'Descarga directa'} className={inputCls}>
            {CHANNELS.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </label>
      </div>

      {/* Archivo o enlace */}
      <div className="rounded-lg border border-space-border p-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
            className="btn btn-secondary !px-3 !py-1.5 !text-xs"
          >
            <Upload size={13} /> {uploading ? 'Subiendo…' : 'Subir instalador'}
          </button>
          <input
            ref={fileRef}
            type="file"
            className="hidden"
            onChange={(e) => handleFile(e.target.files?.[0])}
          />
          {uploading && (
            <span className="flex items-center gap-2 text-xs text-muted">
              <span className="h-1.5 w-28 overflow-hidden rounded-full bg-white/10">
                <span
                  className="block h-full rounded-full bg-indigo-400 transition-[width] duration-200"
                  style={{ width: `${uploadPct}%` }}
                />
              </span>
              {uploadPct}%
            </span>
          )}
          {!uploading && uploadDone && (
            <span className="flex items-center gap-1 text-xs text-emerald-300">
              <Check size={13} /> Archivo subido correctamente
            </span>
          )}
          {uploadError && (
            <span className="text-xs text-red-300">{uploadError}</span>
          )}
          {fileUrl && (
            <span className="max-w-[280px] truncate font-mono text-[11px] text-emerald-300" title={fileUrl}>
              {fileUrl.split('/').pop()}
            </span>
          )}
          <label className="flex items-center gap-1.5 text-xs text-muted">
            <input
              type="checkbox"
              checked={external}
              onChange={(e) => setExternal(e.target.checked)}
              className="h-3.5 w-3.5 accent-indigo-500"
            />
            Enlace externo (tienda/web)
          </label>
        </div>
        {external && (
          <input
            value={fileUrl}
            onChange={(e) => setFileUrl(e.target.value)}
            placeholder="https://… pega la URL del enlace externo"
            className={`${inputCls} mt-2 font-mono !text-xs`}
          />
        )}
        <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div>
            <span className="text-[10px] uppercase tracking-wider text-muted">Tamaño</span>
            <p className="font-mono text-xs text-bone">{sizeLabel || '—'}</p>
          </div>
          <div className="col-span-2">
            <span className="text-[10px] uppercase tracking-wider text-muted">SHA-256</span>
            <p className="truncate font-mono text-[11px] text-muted" title={checksum}>
              {checksum ? `${checksum.slice(0, 16)}…` : '—'}
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <label className={labelCls}>
          Texto del botón
          <input name="button_label" defaultValue={release?.button_label ?? 'Descargar'} className={inputCls} />
        </label>
        <label className={labelCls}>
          Red / permisos
          <input name="network" defaultValue={release?.network ?? ''} placeholder="LAN/Offline" className={inputCls} />
        </label>
        <label className={labelCls}>
          Hardware
          <input name="hardware" defaultValue={release?.hardware ?? ''} placeholder="PDA/Escáner" className={inputCls} />
        </label>
        <label className={labelCls}>
          Orden
          <input name="sort_order" type="number" defaultValue={release?.sort_order ?? 0} className={inputCls} />
        </label>
      </div>
      <label className={labelCls}>
        Notas de la versión (changelog)
        <textarea name="notes" rows={2} defaultValue={release?.notes ?? ''} className={inputCls} />
      </label>
      <label className={labelCls}>
        Requisitos / instalación rápida
        <textarea name="requirements" rows={2} defaultValue={release?.requirements ?? ''} className={inputCls} />
      </label>

      <div className="flex flex-wrap items-center gap-4 text-sm text-bone">
        <label className="flex items-center gap-2">
          <input type="checkbox" name="is_active" defaultChecked={release?.is_active ?? true} className="h-4 w-4 accent-indigo-500" />
          Activa (visible)
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="is_default" defaultChecked={release?.is_default ?? false} className="h-4 w-4 accent-indigo-500" />
          Versión por defecto
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="signed" defaultChecked={release?.signed ?? false} className="h-4 w-4 accent-indigo-500" />
          Firmado digitalmente
        </label>
      </div>

      <div className="flex justify-end gap-2 pt-1">
        <button type="button" onClick={onCancel} className="btn btn-secondary !py-1.5 !text-xs">
          Cancelar
        </button>
        <button type="submit" disabled={pending || uploading} className="btn btn-primary !py-1.5 !text-xs">
          {pending ? 'Guardando…' : isNew ? 'Añadir versión' : 'Guardar versión'}
        </button>
      </div>
    </form>
  );
}
