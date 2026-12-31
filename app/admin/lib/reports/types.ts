// Modelo de datos de reportes: tablas de filas tipadas que los
// renderers (pantalla, PDF, XLSX, CSV) consumen igual.

export interface ReportKpi {
  label: string;
  value: string;
  hint?: string;
}

export interface ReportColumn {
  key: string;
  label: string;
  align?: 'left' | 'right';
}

export interface ReportRow {
  [key: string]: string | number;
}

export interface ReportTable {
  title?: string;
  columns: ReportColumn[];
  rows: ReportRow[];
}

export interface ReportData {
  id: string;
  title: string;
  description: string;
  area: string;
  /** Etiqueta del período aplicado, ej. "01/01/2026 → 31/12/2026" */
  periodLabel: string;
  kpis: ReportKpi[];
  /** Tablas ordenadas; la primera suele ser el detalle principal. */
  tables: ReportTable[];
  /** Bullet points explicativos ("por qué" del reporte). */
  insights: string[];
  generatedAt: string;
}

export interface ReportDef {
  id: string;
  area: string;
  title: string;
  description: string;
  /** true = admite filtro de fechas desde/hasta */
  dateRange: boolean;
}

export interface ReportRange {
  from: Date | null;
  to: Date | null;
}
