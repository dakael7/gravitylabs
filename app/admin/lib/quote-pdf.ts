import { createHash } from 'crypto';
import PDFDocument from 'pdfkit';
import type { Quote, QuoteItem } from '../lib';
import type { CertificateOperator } from './certificate';

// Genera la cotización PDF corporativa.
// Se produce on-demand en el route handler /admin/cotizaciones/[id]/pdf.

const INK = '#0f172a';
const MUTED = '#475569';
const LINE = '#cbd5e1';

function fmtDate(iso: string | null | undefined) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('es-VE', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
}

function fmtMoney(n: number, currency: string) {
  return `${currency} ${n.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fingerprint(q: Quote) {
  return createHash('sha256')
    .update(`${q.quote_number}|${q.total}|${q.valid_until}|${q.id}`)
    .digest('hex')
    .toUpperCase();
}

export function buildQuotePdf(
  quote: Quote,
  items: QuoteItem[],
  operator: CertificateOperator | null,
  logoPng: Buffer | null = null,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'LETTER',
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
      info: {
        Title: `Cotización ${quote.quote_number}`,
        Author: 'Gravity Labs',
        Subject: 'Cotización comercial',
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const W = doc.page.width;
    const M = 56;

    // ---------- Header ----------
    doc.rect(0, 0, W, 120).fill('#0f172a');

    let tx = M;
    if (logoPng) {
      try {
        doc.circle(M + 32, 58, 32).fill('#ffffff');
        doc.image(logoPng, M + 10, 36, { width: 44, height: 44 });
        tx = M + 84;
      } catch {
        // logo no procesable: se omite
      }
    }

    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(22).text('GRAVITY LABS', tx, 34);
    doc.fillColor('#93c5fd').font('Helvetica').fontSize(10).text('Soluciones digitales para el negocio', tx, 62);
    doc.fillColor('#fbbf24').font('Helvetica-Bold').fontSize(15).text('COTIZACIÓN', tx, 80);
    doc.fillColor('#e2e8f0').font('Helvetica').fontSize(10)
      .text(`Nº ${quote.quote_number}  ·  Emitida: ${fmtDate(quote.issued_at)}`, tx, 100);

    let y = 150;

    // ---------- Datos cliente / vigencia ----------
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(13).text('Datos de la cotización', M, y);
    y += 20;

    const clientLabel = quote.client_name ?? quote.prospect_name ?? '—';
    const clientRif = quote.client_rif ?? quote.prospect_rif ?? '—';
    const meta: [string, string][] = [
      ['Cliente', clientLabel],
      ['RIF / Identificación', clientRif],
      ...(quote.prospect_email ? [['Email', quote.prospect_email] as [string, string]] : []),
      ...(quote.prospect_phone ? [['Teléfono', quote.prospect_phone] as [string, string]] : []),
      ...(quote.client_legal_name ? [['Razón social', quote.client_legal_name] as [string, string]] : []),
      ['Emitida', fmtDate(quote.issued_at)],
      ['Válida hasta', fmtDate(quote.valid_until)],
      ['Validez de la oferta', `${quote.validity_days} días`],
      ['Moneda', quote.currency],
    ];

    const boxHeight = meta.length * 20 + 20;
    doc.roundedRect(M, y, W - M * 2, boxHeight, 8).fillAndStroke('#f8fafc', LINE);
    let ry = y + 12;
    meta.forEach(([k, v]) => {
      doc.fillColor(MUTED).font('Helvetica').fontSize(8.5).text(k.toUpperCase(), M + 16, ry, { width: 170 });
      doc.fillColor(INK).font('Helvetica-Bold').fontSize(9.5).text(v, M + 190, ry, { width: W - M * 2 - 210 });
      ry += 20;
    });
    y += boxHeight + 24;

    // ---------- Tabla de ítems ----------
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(13).text('Detalle', M, y);
    y += 18;

    const colDesc = M + 16;
    const colQty = W - M - 300;
    const colPrice = W - M - 190;
    const colTotal = W - M - 70;

    // Header de tabla
    doc.rect(M, y, W - M * 2, 22).fill('#0f172a');
    doc.fillColor('#e2e8f0').font('Helvetica-Bold').fontSize(8)
      .text('ARTÍCULO / SERVICIO', colDesc + 8, y + 7, { width: colQty - colDesc - 16 })
      .text('CANT.', colQty, y + 7, { width: 60, align: 'right' })
      .text('P. UNITARIO', colPrice, y + 7, { width: 90, align: 'right' })
      .text('TOTAL', colTotal - 10, y + 7, { width: 90, align: 'right' });
    y += 22;

    items.forEach((item, idx) => {
      const lineTotal = item.quantity * item.unit_price;
      const desc = item.product_name ? `${item.description}  ·  ${item.product_name}` : item.description;
      // Estimar altura por texto largo
      const descHeight = doc.heightOfString(desc, { width: colQty - colDesc - 16 });
      const rowH = Math.max(24, descHeight + 12);
      if (y + rowH > doc.page.height - 140) {
        doc.addPage();
        y = 60;
      }
      if (idx % 2 === 0) doc.rect(M, y, W - M * 2, rowH).fill('#f8fafc');
      doc.fillColor(INK).font('Helvetica').fontSize(9)
        .text(desc, colDesc + 8, y + 7, { width: colQty - colDesc - 16 });
      doc.text(item.quantity.toLocaleString('es-VE'), colQty, y + 7, { width: 60, align: 'right' });
      doc.text(fmtMoney(item.unit_price, quote.currency), colPrice, y + 7, { width: 90, align: 'right' });
      doc.text(fmtMoney(lineTotal, quote.currency), colTotal - 10, y + 7, { width: 90, align: 'right' });
      doc.moveTo(M, y + rowH).lineTo(W - M, y + rowH).strokeColor('#e2e8f0').lineWidth(0.5).stroke();
      y += rowH;
    });

    // ---------- Totales ----------
    y += 14;
    const totalsX = W - M - 260;
    const totalRows: [string, string, boolean][] = [
      ['Subtotal', fmtMoney(quote.subtotal, quote.currency), false],
      [`IVA (${quote.tax_rate}%)`, fmtMoney(quote.tax_amount, quote.currency), false],
      ['TOTAL', fmtMoney(quote.total, quote.currency), true],
    ];
    totalRows.forEach(([label, value, bold]) => {
      if (bold) {
        doc.rect(totalsX - 12, y - 4, 272, 24).fill('#0f172a');
        doc.fillColor('#fbbf24').font('Helvetica-Bold').fontSize(11)
          .text(label, totalsX, y, { width: 120 })
          .text(value, totalsX + 120, y, { width: 130, align: 'right' });
        y += 24;
      } else {
        doc.fillColor(MUTED).font('Helvetica').fontSize(9.5)
          .text(label, totalsX, y, { width: 120 })
          .text(value, totalsX + 120, y, { width: 130, align: 'right' });
        y += 18;
      }
    });

    // ---------- Notas / términos ----------
    if (quote.notes || quote.internal_notes) {
      y += 16;
      doc.fillColor(MUTED).font('Helvetica-Oblique').fontSize(8.5)
        .text(quote.notes ?? '', M, y, { width: W - M * 2 - 280, lineGap: 2 });
      y = doc.y + 10;
    }
    doc.fillColor('#94a3b8').font('Helvetica').fontSize(8)
      .text(
        'Esta cotización es una oferta de precios sujeta a disponibilidad y validez indicada. Precios en la moneda indicada; no incluyen costos de implementación no detallados salvo que se specifiquen. Aceptar la cotización no constituye factura; la facturación se emitirá conforme al cierre del acuerdo.',
        M, y, { width: W - M * 2, lineGap: 2 },
      );
    y = doc.y + 24;

    // ---------- Bloque de firma ----------
    if (y > doc.page.height - 190) {
      doc.addPage();
      y = 60;
    }
    const signX = W - M - 260;
    doc.moveTo(signX, y + 60).lineTo(signX + 240, y + 60).strokeColor(LINE).lineWidth(1).stroke();

    if (operator?.signature_png) {
      try {
        doc.image(operator.signature_png, signX + 40, y - 6, { width: 160, height: 60 });
      } catch {
        // firma no procesable: se omite la imagen
      }
    }
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(10)
      .text(operator?.full_name ?? 'Gravity Labs', signX, y + 70, { width: 240, align: 'center' });
    doc.fillColor(MUTED).font('Helvetica').fontSize(8.5)
      .text(operator?.job_title ?? 'Departamento Comercial', signX, y + 84, { width: 240, align: 'center' })
      .text('Gravity Labs', signX, y + 96, { width: 240, align: 'center' })
      .text(`Fecha: ${fmtDate(new Date().toISOString())}`, signX, y + 108, { width: 240, align: 'center' });

    // ---------- Pie ----------
    const footerY = doc.page.height - 70;
    doc.moveTo(M, footerY).lineTo(W - M, footerY).strokeColor(LINE).lineWidth(0.7).stroke();
    doc.fillColor('#94a3b8').font('Helvetica').fontSize(7.5)
      .text(
        `Verificación: ${fingerprint(quote)}  ·  gravitylabs  ·  Cotización ${quote.quote_number}  ·  Página 1 de 1`,
        M, footerY + 12, { width: W - M * 2, align: 'center' },
      );

    doc.end();
  });
}
