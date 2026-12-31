import type { ReportDef } from './types';

// Catálogo de reportes orientados a preguntas de negocio.
// Agrupados por área; cada uno responde una decisión concreta.

export const REPORT_CATALOG: ReportDef[] = [
  // ---------------- FINANZAS ----------------
  {
    id: 'rentabilidad-apps',
    area: 'Finanzas',
    title: 'Rentabilidad por aplicación',
    description:
      'Qué app funciona mejor económicamente y por qué: ingresos, licencias, renovación, churn, ticket promedio y puntaje comparativo.',
    dateRange: true,
  },
  {
    id: 'facturacion-mensual',
    area: 'Finanzas',
    title: 'Facturación mensual',
    description: 'Licencias emitidas e ingresos por mes (últimos 12 meses o el rango elegido).',
    dateRange: true,
  },
  {
    id: 'top-clientes',
    area: 'Finanzas',
    title: 'Top 10 mejores clientes',
    description:
      'Clientes con mayor facturación histórica, licencias vigentes y puntualidad de pago.',
    dateRange: false,
  },
  {
    id: 'peores-clientes',
    area: 'Finanzas',
    title: 'Top 10 clientes de riesgo',
    description:
      'Clientes con más monto vencido, licencias expiradas o suspendidas y menor renovación.',
    dateRange: false,
  },
  {
    id: 'cartera-aging',
    area: 'Finanzas',
    title: 'Cartera y antigüedad de cobros',
    description: 'Saldos pendientes segmentados por días de atraso.',
    dateRange: false,
  },
  {
    id: 'mrr',
    area: 'Finanzas',
    title: 'Ingreso recurrente estimado (MRR)',
    description:
      'Proyección mensual equivalente de las licencias vigentes según su duración y monto.',
    dateRange: false,
  },

  // ---------------- COMERCIAL ----------------
  {
    id: 'embudo-cotizaciones',
    area: 'Comercial',
    title: 'Embudo de cotizaciones',
    description: 'Distribución del pipeline comercial por estado y monto.',
    dateRange: true,
  },
  {
    id: 'conversion-cotizaciones',
    area: 'Comercial',
    title: 'Conversión de cotizaciones',
    description: 'Tasa de cierre por período, motivos de pérdida y tiempo de ciclo.',
    dateRange: true,
  },
  {
    id: 'cotizado-vs-vendido',
    area: 'Comercial',
    title: 'Lo cotizado vs lo vendido',
    description: 'Productos más cotizados comparados con los más licenciados.',
    dateRange: true,
  },
  {
    id: 'clientes-nuevos',
    area: 'Comercial',
    title: 'Clientes nuevos por período',
    description: 'Altas de clientes y su primera compra en el tiempo.',
    dateRange: true,
  },
  {
    id: 'cotizaciones-por-vencer',
    area: 'Comercial',
    title: 'Cotizaciones por vencer y estancadas',
    description: 'Cotizaciones enviadas cerca de expirar y borradores sin movimiento.',
    dateRange: false,
  },
  {
    id: 'descargas-publicas',
    area: 'Comercial',
    title: 'Descargas públicas del catálogo',
    description:
      'Clicks en "Descargar" de la landing por app, plataforma y período — demanda real del catálogo.',
    dateRange: true,
  },

  // ---------------- LICENCIAS Y OPERACIÓN ----------------
  {
    id: 'estado-licencias',
    area: 'Operación',
    title: 'Estado de licencias',
    description: 'Fotografía actual del portafolio: estados, vigencia y facturación.',
    dateRange: false,
  },
  {
    id: 'licencias-por-operador',
    area: 'Operación',
    title: 'Productividad por operador',
    description: 'Licencias emitidas y aprobadas por cada miembro del equipo.',
    dateRange: true,
  },
  {
    id: 'eventos-licencia',
    area: 'Operación',
    title: 'Eventos de licencia',
    description: 'Emisiones, renovaciones, suspensiones y revocaciones por período.',
    dateRange: true,
  },
  {
    id: 'uso-dispositivos',
    area: 'Operación',
    title: 'Uso de dispositivos',
    description: 'Dispositivos vinculados, conectados ahora y capacidad por licencia.',
    dateRange: false,
  },
  {
    id: 'licencias-riesgo',
    area: 'Operación',
    title: 'Licencias en riesgo',
    description: 'Suspendidas, revocadas y vencidas con motivos y antigüedad.',
    dateRange: false,
  },

  // ---------------- IT Y SISTEMA ----------------
  {
    id: 'operadores',
    area: 'IT',
    title: 'Operadores y accesos',
    description: 'Cuentas del panel, roles, estado y última actividad.',
    dateRange: false,
  },
  {
    id: 'api-keys',
    area: 'IT',
    title: 'Claves de API',
    description: 'API keys activas, scopes y último uso.',
    dateRange: false,
  },
  {
    id: 'uso-entrophy',
    area: 'IT',
    title: 'Uso de Entrophy',
    description: 'Conversaciones y mensajes del asistente por operador y período.',
    dateRange: true,
  },
  {
    id: 'memoria-entrophy',
    area: 'IT',
    title: 'Conocimiento recopilado por la IA',
    description:
      'Memorias que Entrophy guardó por operador: notas sobre clientes, productos y decisiones.',
    dateRange: false,
  },
  {
    id: 'workspace-actividad',
    area: 'IT',
    title: 'Actividad del workspace',
    description: 'Notas, notebooks y documentos colaborativos por operador.',
    dateRange: true,
  },
  {
    id: 'salud-sistema',
    area: 'IT',
    title: 'Salud del sistema',
    description: 'Resultado de los chequeos automáticos y errores registrados.',
    dateRange: true,
  },

  // ---------------- GESTIÓN ----------------
  {
    id: 'errores-debug',
    area: 'Gestión',
    title: 'Errores y eventos de debug',
    description: 'Fallos registrados por fuente (uploads, asistente, health, etc.).',
    dateRange: true,
  },
  {
    id: 'notificaciones',
    area: 'Gestión',
    title: 'Notificaciones emitidas',
    description: 'Alertas del sistema por nivel y tipo en el período.',
    dateRange: true,
  },
  {
    id: 'auditoria-critica',
    area: 'Gestión',
    title: 'Auditoría de acciones críticas',
    description:
      'Acciones sensibles verificadas con TOTP: cambios de visibilidad, licencias y configuración.',
    dateRange: true,
  },
];

export const REPORT_AREAS = [...new Set(REPORT_CATALOG.map((r) => r.area))];

export function getReportDef(id: string): ReportDef | undefined {
  return REPORT_CATALOG.find((r) => r.id === id);
}
