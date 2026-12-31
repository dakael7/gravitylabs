import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/app/lib/supabase/server';
import { getReportDef, REPORT_CATALOG } from '../../lib/reports/catalog';
import { parseRange, runReport } from '../../lib/reports/data';
import { FileDown, FileSpreadsheet, FileText } from 'lucide-react';

// Visor de un reporte gerencial: datos en pantalla + exportación
// a PDF (membrete), Excel y CSV.

const th = 'px-3 py-2 text-left text-[11px] font-medium uppercase tracking-wider text-muted';
const td = 'px-3 py-2 text-xs';

function presetDates(days: number) {
  const to = new Date();
  const from = new Date(to.getTime() - days * 864e5);
  const f = (d: Date) => d.toISOString().slice(0, 10);
  return { from: f(from), to: f(to) };
}

export default async function ReporteViewerPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const { id } = await params;
  const { from, to } = await searchParams;
  const def = getReportDef(id);
  if (!def) notFound();

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: me } = await supabase.from('operators').select('role').eq('id', user.id).single();
  if (me?.role !== 'admin') redirect('/admin/reportes');

  const range = parseRange(from, to);
  const report = await runReport(id, supabase, range);
  if (!report) notFound();

  const qs = new URLSearchParams();
  if (from) qs.set('from', from);
  if (to) qs.set('to', to);
  const qsStr = qs.toString();
  const exportHref = (format: string) =>
    `/api/reportes/${id}?format=${format}${qsStr ? `&${qsStr}` : ''}`;

  const presets = [
    { label: '7 días', days: 7 },
    { label: '30 días', days: 30 },
    { label: '90 días', days: 90 },
    { label: '12 meses', days: 365 },
  ];

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="overline">{report.area} · Reportes</p>
          <h1 className="font-display mt-1 text-2xl font-bold text-bone">{report.title}</h1>
          <p className="mt-1 text-sm text-muted">
            {report.description} · Período: <span className="text-bone">{report.periodLabel}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={exportHref('pdf')}
            className="flex items-center gap-1.5 rounded-lg border border-space-border bg-space-deep/70 px-3 py-1.5 text-xs text-bone transition-colors hover:border-indigo-primary"
          >
            <FileText size={13} /> PDF
          </a>
          <a
            href={exportHref('xlsx')}
            className="flex items-center gap-1.5 rounded-lg border border-space-border bg-space-deep/70 px-3 py-1.5 text-xs text-bone transition-colors hover:border-indigo-primary"
          >
            <FileSpreadsheet size={13} /> Excel
          </a>
          <a
            href={exportHref('csv')}
            className="flex items-center gap-1.5 rounded-lg border border-space-border bg-space-deep/70 px-3 py-1.5 text-xs text-bone transition-colors hover:border-indigo-primary"
          >
            <FileDown size={13} /> CSV
          </a>
        </div>
      </header>

      {def.dateRange && (
        <div className="glass-card flex flex-wrap items-center gap-3 p-3">
          <span className="text-xs text-muted">Período:</span>
          {presets.map((p) => {
            const d = presetDates(p.days);
            const active = from === d.from && to === d.to;
            return (
              <Link
                key={p.label}
                href={`/admin/reportes/${id}?from=${d.from}&to=${d.to}`}
                className={`rounded-full border px-3 py-1 text-xs transition-colors ${
                  active
                    ? 'border-indigo-primary bg-indigo-primary/20 text-bone'
                    : 'border-space-border text-muted hover:text-bone'
                }`}
              >
                {p.label}
              </Link>
            );
          })}
          <Link
            href={`/admin/reportes/${id}`}
            className={`rounded-full border px-3 py-1 text-xs transition-colors ${
              !from && !to
                ? 'border-indigo-primary bg-indigo-primary/20 text-bone'
                : 'border-space-border text-muted hover:text-bone'
            }`}
          >
            Todo
          </Link>
          <form method="GET" className="ml-auto flex items-center gap-2">
            <input
              type="date"
              name="from"
              defaultValue={from ?? ''}
              className="rounded-lg border border-space-border bg-space-deep px-2 py-1 text-xs text-bone"
            />
            <span className="text-xs text-muted">→</span>
            <input
              type="date"
              name="to"
              defaultValue={to ?? ''}
              className="rounded-lg border border-space-border bg-space-deep px-2 py-1 text-xs text-bone"
            />
            <button
              type="submit"
              className="rounded-lg bg-indigo-primary px-3 py-1 text-xs font-medium text-white"
            >
              Aplicar
            </button>
          </form>
        </div>
      )}

      {report.kpis.length > 0 && (
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {report.kpis.map((k) => (
            <div key={k.label} className="glass-card p-4">
              <p className="text-[10px] font-medium uppercase tracking-wider text-muted">{k.label}</p>
              <p className="mt-1 truncate font-display text-lg font-bold text-bone">{k.value}</p>
              {k.hint && <p className="mt-0.5 truncate text-[10px] text-muted">{k.hint}</p>}
            </div>
          ))}
        </section>
      )}

      {report.insights.length > 0 && (
        <section className="glass-card border-l-2 border-amber-400/60 p-4">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-amber-300">Hallazgos</p>
          <ul className="space-y-1.5">
            {report.insights.map((s, i) => (
              <li key={i} className="flex gap-2 text-xs leading-relaxed text-muted">
                <span className="text-amber-300">•</span> {s}
              </li>
            ))}
          </ul>
        </section>
      )}

      {report.tables.map((t, i) => (
        <section key={i} className="glass-card overflow-x-auto">
          {t.title && <h2 className="border-b border-space-border px-4 py-3 text-sm font-semibold text-bone">{t.title}</h2>}
          <table className="w-full">
            <thead>
              <tr className="border-b border-space-border">
                {t.columns.map((c) => (
                  <th key={c.key} className={`${th} ${c.align === 'right' ? 'text-right' : ''}`}>
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {t.rows.length === 0 && (
                <tr>
                  <td colSpan={t.columns.length} className={`${td} py-6 text-center text-muted`}>
                    Sin datos.
                  </td>
                </tr>
              )}
              {t.rows.map((row, ri) => (
                <tr key={ri} className="border-b border-space-border/50 last:border-0">
                  {t.columns.map((c) => (
                    <td
                      key={c.key}
                      className={`${td} ${c.align === 'right' ? 'text-right' : ''} ${
                        c.key === 'app' || c.key === 'cliente' || c.key === 'operador' || c.key === 'producto' || c.key === 'titulo' || c.key === 'nombre' || c.key === 'licencia'
                          ? 'font-medium text-bone'
                          : 'text-muted'
                      }`}
                    >
                      {String(row[c.key] ?? '—')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}

      <p className="text-center text-[10px] text-muted/60">
        {REPORT_CATALOG.length} reportes disponibles ·{' '}
        <Link href="/admin/reportes" className="text-indigo-bright hover:underline">
          Volver al catálogo
        </Link>
      </p>
    </div>
  );
}
