'use client';

import { useMemo, useState, useTransition } from 'react';
import {
  Activity,
  Check,
  Database,
  FileUp,
  Play,
  RefreshCw,
  Server,
  Sparkles,
  Terminal,
  UserCheck,
  X,
} from 'lucide-react';
import {
  getDebugLogs,
  runDebugCheck,
  type CheckResult,
  type DebugLogRow,
} from './actions';

const CHECKS: { id: string; title: string; desc: string; icon: typeof Database }[] = [
  { id: 'supabase_ping', title: 'Supabase DB', desc: 'Conexión y conteo de operadores', icon: Database },
  { id: 'descargas_catalog', title: 'Catálogo descargas', desc: 'Suites, apps y releases', icon: FileUp },
  { id: 'debug_logs_table', title: 'Tabla debug_logs', desc: 'Verifica que la migración está aplicada', icon: Terminal },
  { id: 'auth_session', title: 'Sesión / operador', desc: 'Usuario autenticado y rol', icon: UserCheck },
  { id: 'vercel_blob', title: 'Vercel Blob', desc: 'Token y acceso al store', icon: Server },
  { id: 'entrophy_models', title: 'Modelos Entrophy', desc: 'Modelos configurados (sin llamar APIs)', icon: Sparkles },
  { id: 'entrophy_ping', title: 'Ping Entrophy', desc: 'Llamada real al modelo más barato', icon: Activity },
];

type CheckState =
  | { status: 'idle' }
  | { status: 'running' }
  | { status: 'done'; result: CheckResult };

const LEVEL_STYLES: Record<string, string> = {
  debug: 'text-zinc-400',
  info: 'text-indigo-300',
  warn: 'text-amber-300',
  error: 'text-red-300',
};

export function DebugPanel({
  initialLogs,
  operatorNames,
}: {
  initialLogs: DebugLogRow[];
  operatorNames: Record<string, string>;
}) {
  const [checks, setChecks] = useState<Record<string, CheckState>>({});
  const [pending, startTransition] = useTransition();
  const [logs, setLogs] = useState(initialLogs);
  const [filterSource, setFilterSource] = useState('');
  const [filterLevel, setFilterLevel] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);

  const sources = useMemo(
    () => [...new Set(logs.map((l) => l.source))].sort(),
    [logs],
  );

  const filteredLogs = useMemo(
    () =>
      logs.filter(
        (l) =>
          (!filterSource || l.source === filterSource) &&
          (!filterLevel || l.level === filterLevel),
      ),
    [logs, filterSource, filterLevel],
  );

  function runCheck(id: string) {
    setChecks((c) => ({ ...c, [id]: { status: 'running' } }));
    startTransition(async () => {
      const result = await runDebugCheck(id);
      setChecks((c) => ({ ...c, [id]: { status: 'done', result } }));
    });
  }

  function runAll() {
    for (const c of CHECKS) {
      if (checks[c.id]?.status !== 'done') runCheck(c.id);
    }
  }

  function refreshLogs() {
    startTransition(async () => {
      setLogs(await getDebugLogs());
    });
  }

  return (
    <div className="space-y-8">
      {/* Módulos de prueba */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-display text-lg font-bold text-bone">Módulos de prueba</h2>
          <button type="button" onClick={runAll} disabled={pending} className="btn btn-secondary !px-3 !py-1.5 !text-xs">
            <Play size={13} /> Ejecutar todos
          </button>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {CHECKS.map(({ id, title, desc, icon: Icon }) => {
            const state = checks[id] ?? { status: 'idle' as const };
            return (
              <div key={id} className="glass-card p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-300">
                      <Icon size={15} />
                    </span>
                    <div>
                      <p className="text-sm font-semibold text-bone">{title}</p>
                      <p className="text-[11px] text-muted">{desc}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => runCheck(id)}
                    disabled={state.status === 'running' || pending}
                    className="btn btn-secondary !px-2.5 !py-1 !text-[11px]"
                  >
                    {state.status === 'running' ? '…' : 'Probar'}
                  </button>
                </div>
                {state.status === 'done' && (
                  <div
                    className={`mt-3 rounded-lg border px-3 py-2 text-xs ${
                      state.result.ok
                        ? 'border-emerald-400/25 bg-emerald-500/10 text-emerald-200'
                        : 'border-red-400/25 bg-red-500/10 text-red-200'
                    }`}
                  >
                    <p className="flex items-center gap-1.5 font-medium">
                      {state.result.ok ? <Check size={13} /> : <X size={13} />}
                      {state.result.ok ? 'OK' : 'Falló'} · {state.result.ms} ms
                    </p>
                    {state.result.detail && (
                      <p className="mt-1 break-all font-mono text-[11px] opacity-90">
                        {state.result.detail}
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Visor de logs */}
      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-lg font-bold text-bone">
            Registro de actividad
            <span className="ml-2 text-xs font-normal text-muted">{filteredLogs.length} eventos</span>
          </h2>
          <div className="flex items-center gap-2">
            <select
              value={filterSource}
              onChange={(e) => setFilterSource(e.target.value)}
              className="rounded-lg border border-space-border bg-space-deep px-2 py-1.5 text-xs text-bone"
            >
              <option value="">Todas las fuentes</option>
              {sources.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            <select
              value={filterLevel}
              onChange={(e) => setFilterLevel(e.target.value)}
              className="rounded-lg border border-space-border bg-space-deep px-2 py-1.5 text-xs text-bone"
            >
              <option value="">Todos los niveles</option>
              {['debug', 'info', 'warn', 'error'].map((l) => (
                <option key={l} value={l}>{l}</option>
              ))}
            </select>
            <button
              type="button"
              onClick={refreshLogs}
              disabled={pending}
              className="btn btn-secondary !px-3 !py-1.5 !text-xs"
            >
              <RefreshCw size={13} className={pending ? 'animate-spin' : ''} /> Actualizar
            </button>
          </div>
        </div>

        <div className="glass-card overflow-hidden">
          {filteredLogs.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted">
              Sin eventos todavía. Las herramientas instrumentadas (subidas, asistente,
              catálogo de descargas, blob-upload) escribirán aquí.
            </p>
          ) : (
            <div className="max-h-[480px] overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-space-deep/95 text-muted">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Hora</th>
                    <th className="px-4 py-2.5 font-medium">Nivel</th>
                    <th className="px-4 py-2.5 font-medium">Fuente</th>
                    <th className="px-4 py-2.5 font-medium">Operador</th>
                    <th className="px-4 py-2.5 font-medium">Mensaje</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredLogs.map((l) => (
                    <tr
                      key={l.id}
                      className="border-t border-space-border/60 hover:bg-white/[0.02]"
                    >
                      <td className="whitespace-nowrap px-4 py-2 font-mono text-[11px] text-muted">
                        {new Date(l.created_at).toLocaleString('es-VE', {
                          hour12: false,
                          day: '2-digit',
                          month: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </td>
                      <td className={`px-4 py-2 font-mono uppercase ${LEVEL_STYLES[l.level] ?? ''}`}>
                        {l.level}
                      </td>
                      <td className="px-4 py-2 font-mono text-[11px] text-bone">{l.source}</td>
                      <td className="px-4 py-2 text-muted">
                        {l.operator_id ? (operatorNames[l.operator_id] ?? l.operator_id.slice(0, 8)) : '—'}
                      </td>
                      <td className="px-4 py-2">
                        <button
                          type="button"
                          onClick={() => setExpanded(expanded === l.id ? null : l.id)}
                          className="text-left text-bone hover:text-indigo-300"
                        >
                          {l.message}
                          {l.meta && (
                            <span className="ml-1 text-muted">[{expanded === l.id ? '−' : '+'}]</span>
                          )}
                        </button>
                        {expanded === l.id && l.meta && (
                          <pre className="mt-1 max-h-40 overflow-auto rounded-lg bg-space-deep p-2 font-mono text-[10px] text-muted">
                            {JSON.stringify(l.meta, null, 2)}
                          </pre>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
