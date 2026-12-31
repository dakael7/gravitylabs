import { requireAdmin } from '@/app/admin/actions';
import { getReportDef } from '@/app/admin/lib/reports/catalog';
import { parseRange, runReport } from '@/app/admin/lib/reports/data';
import { buildReportPdf } from '@/app/admin/lib/reports/pdf';
import { buildReportXlsx, buildReportCsv } from '@/app/admin/lib/reports/sheets';

// GET /api/reportes/[id]?format=pdf|xlsx|csv&from=YYYY-MM-DD&to=YYYY-MM-DD
// Exporta un reporte gerencial en el formato pedido (solo administradores).

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const def = getReportDef(id);
    if (!def) return Response.json({ error: 'Reporte no encontrado' }, { status: 404 });

    const { supabase } = await requireAdmin();

    const url = new URL(req.url);
    const format = url.searchParams.get('format') ?? 'pdf';
    const range = parseRange(url.searchParams.get('from'), url.searchParams.get('to'));

    const report = await runReport(id, supabase, range);
    if (!report) return Response.json({ error: 'Reporte no encontrado' }, { status: 404 });

    const safe = id.replace(/[^a-z0-9-]/g, '');
    const stamp = new Date().toISOString().slice(0, 10);

    if (format === 'pdf') {
      const pdf = await buildReportPdf(report);
      return new Response(new Uint8Array(pdf), {
        headers: {
          'content-type': 'application/pdf',
          'content-disposition': `attachment; filename="reporte-${safe}-${stamp}.pdf"`,
        },
      });
    }
    if (format === 'xlsx') {
      const xlsx = buildReportXlsx(report);
      return new Response(new Uint8Array(xlsx), {
        headers: {
          'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'content-disposition': `attachment; filename="reporte-${safe}-${stamp}.xlsx"`,
        },
      });
    }
    if (format === 'csv') {
      const csv = buildReportCsv(report);
      return new Response(csv, {
        headers: {
          'content-type': 'text/csv; charset=utf-8',
          'content-disposition': `attachment; filename="reporte-${safe}-${stamp}.csv"`,
        },
      });
    }
    return Response.json({ error: 'Formato no soportado (pdf|xlsx|csv)' }, { status: 400 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Error generando reporte';
    const status = /autenticado|autorizado|administrador|inactivo/i.test(message) ? 401 : 500;
    return Response.json({ error: message }, { status });
  }
}
