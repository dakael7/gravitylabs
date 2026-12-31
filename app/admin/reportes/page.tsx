import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/app/lib/supabase/server';
import { REPORT_CATALOG, REPORT_AREAS } from '../lib/reports/catalog';
import { FileBarChart } from 'lucide-react';

// Catálogo de reportes gerenciales (solo administradores).
// Cada reporte se ve en /admin/reportes/[id] y se exporta a PDF/Excel/CSV.

export default async function ReportesPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: me } = await supabase.from('operators').select('role').eq('id', user.id).single();
  if (me?.role !== 'admin') {
    return (
      <div className="glass-card max-w-lg p-8 text-center">
        <h1 className="font-display text-xl font-bold text-bone">Acceso restringido</h1>
        <p className="mt-2 text-sm text-muted">Los reportes gerenciales están disponibles solo para administradores.</p>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <header>
        <p className="overline">Gestión</p>
        <h1 className="font-display mt-1 text-3xl font-bold text-bone">Reportes gerenciales</h1>
        <p className="mt-1 text-sm text-muted">
          {REPORT_CATALOG.length} reportes orientados a decisiones: finanzas, comercial, operación, IT y gestión.
          Cada uno se exporta a PDF, Excel o CSV con membrete corporativo.
        </p>
      </header>

      {REPORT_AREAS.map((area) => (
        <section key={area}>
          <h2 className="font-display mb-3 text-sm font-semibold uppercase tracking-wider text-indigo-bright">
            {area}
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {REPORT_CATALOG.filter((r) => r.area === area).map((r) => (
              <Link
                key={r.id}
                href={`/admin/reportes/${r.id}`}
                className="glass-card glass-card-hover group p-4"
              >
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 rounded-lg bg-indigo-primary/15 p-2 text-indigo-bright">
                    <FileBarChart size={16} />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-bone group-hover:text-indigo-bright">{r.title}</p>
                    <p className="mt-1 line-clamp-2 text-xs leading-snug text-muted">{r.description}</p>
                    {r.dateRange && (
                      <p className="mt-2 text-[10px] uppercase tracking-wide text-muted/60">Con filtro de fechas</p>
                    )}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
