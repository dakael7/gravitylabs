import PDFDocument from 'pdfkit';
import type { ReportData, ReportTable } from './types';

// Genera el PDF formal del reporte con membrete corporativo
// (mismo estilo que las constancias de licencia).

const INK = '#0f172a';
const MUTED = '#475569';
const LINE = '#cbd5e1';
const HEADER_BG = '#0f172a';
const ACCENT = '#fbbf24';

function fmtDateTime(iso: string) {
  return new Date(iso).toLocaleDateString('es-VE', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const MAX_COLS_PER_ROW = 8;

export function buildReportPdf(report: ReportData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'LETTER',
      margins: { top: 0, bottom: 60, left: 50, right: 50 },
      info: {
        Title: `${report.title} — Gravity Labs`,
        Author: 'Gravity Labs',
        Subject: report.description,
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const W = doc.page.width;
    const M = 50;
    const contentW = W - M * 2;

    // ---------- Membrete ----------
    doc.rect(0, 0, W, 118).fill(HEADER_BG);
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(20).text('GRAVITY LABS', M, 26);
    doc.fillColor('#93c5fd').font('Helvetica').fontSize(9).text('Soluciones digitales para el negocio', M, 50);
    doc.fillColor(ACCENT).font('Helvetica-Bold').fontSize(13).text('REPORTE GERENCIAL', M, 66);
    doc.fillColor('#e2e8f0').font('Helvetica').fontSize(9).text(report.area.toUpperCase(), M, 84);
    doc.fillColor('#64748b').font('Helvetica').fontSize(8)
      .text(`Período: ${report.periodLabel}`, M, 98)
      .text(`Generado: ${fmtDateTime(report.generatedAt)}`, M, 110);

    let y = 140;

    // ---------- Título ----------
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(15).text(report.title, M, y, { width: contentW });
    y = doc.y + 4;
    doc.fillColor(MUTED).font('Helvetica').fontSize(9).text(report.description, M, y, { width: contentW });
    y = doc.y + 14;

    // ---------- KPIs ----------
    if (report.kpis.length) {
      const cols = Math.min(report.kpis.length, 4);
      const gap = 8;
      const boxW = (contentW - gap * (cols - 1)) / cols;
      const boxH = 52;
      report.kpis.slice(0, 8).forEach((k, i) => {
        const col = i % cols;
        const row = Math.floor(i / cols);
        const x = M + col * (boxW + gap);
        const yy = y + row * (boxH + gap);
        if (yy + boxH > doc.page.height - 80) {
          doc.addPage();
          y = 60;
        }
        doc.roundedRect(x, yy, boxW, boxH, 6).fillAndStroke('#f8fafc', LINE);
        doc.fillColor(MUTED).font('Helvetica').fontSize(7).text(k.label.toUpperCase(), x + 8, yy + 8, { width: boxW - 16 });
        doc.fillColor(INK).font('Helvetica-Bold').fontSize(13).text(k.value, x + 8, yy + 22, { width: boxW - 16 });
        if (k.hint) doc.fillColor(MUTED).font('Helvetica').fontSize(7).text(k.hint, x + 8, yy + 40, { width: boxW - 16 });
      });
      y += Math.ceil(Math.min(report.kpis.length, 8) / cols) * (boxH + gap) + 6;
    }

    // ---------- Insights ----------
    if (report.insights.length) {
      ensureSpace(doc, y, 30);
      doc.fillColor(ACCENT).font('Helvetica-Bold').fontSize(9).text('HALLAZGOS', M, y);
      y += 14;
      for (const ins of report.insights) {
        ensureSpace(doc, y, 24);
        doc.fillColor(MUTED).font('Helvetica').fontSize(8.5)
          .text(`•  ${ins}`, M + 6, y, { width: contentW - 12, lineGap: 1.5 });
        y = doc.y + 4;
      }
      y += 10;
    }

    // ---------- Tablas ----------
    for (const table of report.tables) {
      y = renderTable(doc, table, y, contentW, M);
      y += 16;
    }

    // ---------- Pie de cada página ----------
    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i++) {
      doc.switchToPage(range.start + i);
      const footerY = doc.page.height - 42;
      doc.moveTo(M, footerY).lineTo(W - M, footerY).strokeColor(LINE).lineWidth(0.7).stroke();
      doc.fillColor('#94a3b8').font('Helvetica').fontSize(7)
        .text(
          `Gravity Labs · Reporte gerencial · ${report.title} · Página ${i + 1} de ${range.count}`,
          M, footerY + 8, { width: contentW, align: 'center' },
        )
        .text('Documento generado electrónicamente — no requiere firma autógrafa.', M, footerY + 18, {
          width: contentW,
          align: 'center',
        });
    }

    doc.end();
  });
}

function ensureSpace(doc: PDFKit.PDFDocument, y: number, needed: number) {
  if (y + needed > doc.page.height - 70) doc.addPage();
}

function renderTable(
  doc: PDFKit.PDFDocument,
  table: ReportTable,
  startY: number,
  contentW: number,
  M: number,
): number {
  const cols = table.columns.slice(0, MAX_COLS_PER_ROW);
  const n = cols.length;
  if (!n) return startY;

  // Anchos proporcionales al contenido (máx 34 chars por col)
  const weights = cols.map((c) => {
    const headerLen = c.label.length;
    const maxCell = table.rows.reduce((m, r) => Math.max(m, String(r[c.key] ?? '').length), 0);
    return Math.min(Math.max(headerLen, maxCell, 6), 40);
  });
  const totalW = weights.reduce((a, b) => a + b, 0);
  const widths = weights.map((w) => (w / totalW) * contentW);

  const rowH = 15;
  const headerH = 18;
  let y = startY;

  const drawHeader = () => {
    if (y + headerH > doc.page.height - 70) {
      doc.addPage();
      y = 60;
    }
    doc.rect(M, y, contentW, headerH).fill(HEADER_BG);
    let x = M;
    cols.forEach((c, i) => {
      doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(7.5)
        .text(c.label.toUpperCase(), x + 4, y + 5, { width: widths[i] - 8, align: c.align === 'right' ? 'right' : 'left' });
      x += widths[i];
    });
    y += headerH;
  };

  if (table.title) {
    if (y + 20 > doc.page.height - 70) doc.addPage();
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(10).text(table.title, M, y);
    y += 18;
  }
  drawHeader();

  table.rows.forEach((row, ri) => {
    if (y + rowH > doc.page.height - 70) {
      doc.addPage();
      y = 60;
      drawHeader();
    }
    if (ri % 2 === 1) doc.rect(M, y, contentW, rowH).fill('#f8fafc');
    let x = M;
    cols.forEach((c, i) => {
      const raw = row[c.key];
      const text = raw === undefined || raw === null ? '—' : String(raw);
      doc.fillColor(INK).font('Helvetica').fontSize(7.5)
        .text(text, x + 4, y + 4, {
          width: widths[i] - 8,
          align: c.align === 'right' ? 'right' : 'left',
          ellipsis: true,
        });
      x += widths[i];
    });
    doc.moveTo(M, y + rowH).lineTo(M + contentW, y + rowH).strokeColor('#e2e8f0').lineWidth(0.4).stroke();
    y += rowH;
  });

  if (!table.rows.length) {
    doc.fillColor(MUTED).font('Helvetica').fontSize(8).text('Sin datos.', M + 4, y + 4);
    y += rowH;
  }
  return y;
}
