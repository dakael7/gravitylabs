import type { SupabaseClient } from '@supabase/supabase-js';
import type { ReportData, ReportRange } from './types';
import { loadCore, type ReportCtx } from './ctx';
import * as finanzas from './data-finanzas';
import * as comercial from './data-comercial';
import * as operacion from './data-operacion';
import * as it from './data-it';
import * as gestion from './data-gestion';

// Punto de entrada: carga los datasets y ejecuta el reporte pedido.

export function parseRange(from?: string | null, to?: string | null): ReportRange {
  const parse = (s?: string | null) => {
    if (!s) return null;
    const d = new Date(s.length === 10 ? `${s}T00:00:00` : s);
    return Number.isNaN(d.getTime()) ? null : d;
  };
  return { from: parse(from), to: parse(to) };
}

export async function runReport(
  id: string,
  supabase: SupabaseClient,
  range: ReportRange,
): Promise<ReportData | null> {
  const ctx: ReportCtx = {
    supabase,
    from: range.from,
    to: range.to,
    now: new Date(),
  };
  const data = await loadCore(supabase);

  switch (id) {
    // Finanzas
    case 'rentabilidad-apps': return finanzas.reportRentabilidadApps(ctx, data);
    case 'facturacion-mensual': return finanzas.reportFacturacionMensual(ctx, data);
    case 'top-clientes': return finanzas.reportTopClientes(ctx, data);
    case 'peores-clientes': return finanzas.reportPeoresClientes(ctx, data);
    case 'cartera-aging': return finanzas.reportCartera(ctx, data);
    case 'mrr': return finanzas.reportMrr(ctx, data);
    // Comercial
    case 'embudo-cotizaciones': return comercial.reportEmbudo(ctx, data);
    case 'conversion-cotizaciones': return comercial.reportConversion(ctx, data);
    case 'cotizado-vs-vendido': return comercial.reportCotizadoVsVendido(ctx, data);
    case 'clientes-nuevos': return comercial.reportClientesNuevos(ctx, data);
    case 'cotizaciones-por-vencer': return comercial.reportCotizacionesPorVencer(ctx, data);
    case 'descargas-publicas': return comercial.reportDescargasPublicas(ctx, data);
    // Operación
    case 'estado-licencias': return operacion.reportEstadoLicencias(ctx, data);
    case 'licencias-por-operador': return operacion.reportLicenciasPorOperador(ctx, data);
    case 'eventos-licencia': return operacion.reportEventosLicencia(ctx, data);
    case 'uso-dispositivos': return operacion.reportUsoDispositivos(ctx, data);
    case 'licencias-riesgo': return operacion.reportLicenciasRiesgo(ctx, data);
    // IT
    case 'operadores': return it.reportOperadores(ctx, data);
    case 'api-keys': return it.reportApiKeys(ctx, data);
    case 'uso-entrophy': return it.reportUsoEntrophy(ctx, data);
    case 'memoria-entrophy': return it.reportMemoriaEntrophy(ctx, data);
    case 'workspace-actividad': return it.reportWorkspace(ctx, data);
    case 'salud-sistema': return it.reportSaludSistema(ctx, data);
    // Gestión
    case 'errores-debug': return gestion.reportErroresDebug(ctx, data);
    case 'notificaciones': return gestion.reportNotificaciones(ctx, data);
    case 'auditoria-critica': return gestion.reportAuditoriaCritica(ctx, data);
    default: return null;
  }
}
