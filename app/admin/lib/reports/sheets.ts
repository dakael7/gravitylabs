import * as XLSX from 'xlsx';
import type { ReportData, ReportTable } from './types';

// Exportadores tabulares: XLSX (una hoja por tabla) y CSV (secciones).

function sanitizeSheetName(name: string, used: Set<string>): string {
  const base = name.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Tabla';
  let candidate = base;
  let i = 2;
  while (used.has(candidate.toLowerCase())) {
    const suffix = ` (${i})`;
    candidate = base.slice(0, 31 - suffix.length) + suffix;
    i += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

export function buildReportXlsx(report: ReportData): Buffer {
  const wb = XLSX.utils.book_new();

  // Hoja resumen: KPIs + hallazgos
  const summary: (string | number)[][] = [
    ['Reporte', report.title],
    ['Descripción', report.description],
    ['Área', report.area],
    ['Período', report.periodLabel],
    ['Generado', report.generatedAt],
    [],
    ['Indicador', 'Valor', 'Detalle'],
    ...report.kpis.map((k) => [k.label, k.value, k.hint ?? '']),
  ];
  if (report.insights.length) {
    summary.push([], ['Hallazgos'], ...report.insights.map((s) => [s]));
  }
  const wsSummary = XLSX.utils.aoa_to_sheet(summary);
  wsSummary['!cols'] = [{ wch: 28 }, { wch: 40 }, { wch: 50 }];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Resumen');

  const used = new Set(['resumen']);
  report.tables.forEach((table, idx) => {
    const ws = tableToSheet(table);
    const name = sanitizeSheetName(table.title ?? `Tabla ${idx + 1}`, used);
    XLSX.utils.book_append_sheet(wb, ws, name);
  });

  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

function tableToSheet(table: ReportTable) {
  const header = table.columns.map((c) => c.label);
  const rows = table.rows.map((r) => table.columns.map((c) => r[c.key] ?? ''));
  const aoa: (string | number)[][] = table.title ? [[table.title], [], header, ...rows] : [header, ...rows];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = table.columns.map((c) => ({ wch: Math.min(Math.max(c.label.length + 4, 12), 40) }));
  return ws;
}

function csvCell(v: string | number): string {
  const s = String(v ?? '');
  if (/[",\n;]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function buildReportCsv(report: ReportData): string {
  const parts: string[] = [];
  parts.push(csvCell(report.title));
  parts.push(csvCell(`Descripción: ${report.description}`));
  parts.push(csvCell(`Área: ${report.area}`));
  parts.push(csvCell(`Período: ${report.periodLabel}`));
  parts.push(csvCell(`Generado: ${report.generatedAt}`));
  parts.push('');

  if (report.kpis.length) {
    parts.push('INDICADORES');
    parts.push(['Indicador', 'Valor', 'Detalle'].map(csvCell).join(','));
    for (const k of report.kpis) parts.push([k.label, k.value, k.hint ?? ''].map(csvCell).join(','));
    parts.push('');
  }
  if (report.insights.length) {
    parts.push('HALLAZGOS');
    for (const s of report.insights) parts.push(csvCell(s));
    parts.push('');
  }

  report.tables.forEach((table, i) => {
    if (table.title) parts.push(csvCell(table.title));
    parts.push(table.columns.map((c) => csvCell(c.label)).join(','));
    for (const row of table.rows) {
      parts.push(table.columns.map((c) => csvCell(row[c.key] ?? '')).join(','));
    }
    if (i < report.tables.length - 1) parts.push('');
  });

  // BOM para que Excel abra UTF-8 correctamente
  return '﻿' + parts.join('\r\n');
}
