import { createHash } from 'crypto';
import PDFDocument from 'pdfkit';
import type { License } from '../lib';

// Genera la constancia PDF corporativa de una licencia VELVET.
// Se produce on-demand en el route handler /admin/licencias/[id]/certificado.

export interface CertificateOperator {
  full_name: string;
  email: string;
  job_title: string;
  signature_png: Buffer | null;
}

const INK = '#0f172a';
const MUTED = '#475569';
const LINE = '#cbd5e1';

function fmtDate(iso: string | null | undefined, withTime = false) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('es-VE', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
}

function docStatusLabel(l: License) {
  switch (l.effective_status) {
    case 'revoked':
      return 'REVOCADA';
    case 'suspended':
      return 'SUSPENDIDA';
    case 'expired':
      return 'VENCIDA';
    case 'pending':
      return 'PENDIENTE DE APROBACIÓN';
    default:
      return 'APROBADA Y EMITIDA';
  }
}

function fingerprint(l: License) {
  return createHash('sha256')
    .update(`${l.license_key}|${l.client_rif}|${l.expires_at}|${l.client_id}`)
    .digest('hex')
    .toUpperCase();
}

export function buildLicenseCertificate(
  license: License,
  operator: CertificateOperator | null,
  logoPng: Buffer | null = null,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'LETTER',
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
      info: {
        Title: `Constancia de Licencia ${license.license_key}`,
        Author: 'Gravity Labs',
        Subject: 'Constancia de suscripción VELVET Prices',
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const W = doc.page.width;
    const M = 56;
    let y = 0;

    // ---------- Header ----------
    doc.rect(0, 0, W, 120).fill('#0f172a');

    // Logo dentro de un círculo blanco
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
    doc.fillColor('#fbbf24').font('Helvetica-Bold').fontSize(15).text('CONSTANCIA DE LICENCIA DE SOFTWARE', tx, 80);
    doc.fillColor('#e2e8f0').font('Helvetica').fontSize(10).text('Ecosistema VELVET · Producto: VELVET Prices', tx, 100);

    y = 150;

    // ---------- Estado / título ----------
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(13).text('Documento de constancia', M, y);
    y += 20;
    doc.fillColor(MUTED).font('Helvetica').fontSize(9.5)
      .text(
        'Por medio del presente documento, Gravity Labs hace constar que la licencia de software descrita a continuación se encuentra formalmente emitida a favor del suscrito cliente, en los términos y condiciones aquí relacionados.',
        M, y, { width: W - M * 2, lineGap: 2 },
      );
    y = doc.y + 18;

    // ---------- Datos de la licencia ----------
    const boxTop = y;
    const rows: [string, string][] = [
      ['Número de licencia', license.license_key],
      ['Cliente', `${license.client_name ?? ''}  ·  RIF: ${license.client_rif ?? '—'}`],
      ['Producto', `${license.product} — VELVET Prices`],
      ['Condición de pago', license.payment_condition === 'cash' ? 'Contado' : 'Crédito'],
      ['Estado del documento', docStatusLabel(license)],
      ['Fecha de emisión', fmtDate(license.starts_at, true)],
      ['Vigencia', `${fmtDate(license.starts_at)}  →  ${fmtDate(license.expires_at)}`],
      ['Duración', `${license.duration_days} días`],
      ['Límites', `${license.max_consultants ?? 'Sin límite'} consultores · ${license.max_assets ?? 'Sin límite'} activos`],
    ];
    if (license.payment_due_at) rows.push(['Vencimiento del cobro', fmtDate(license.payment_due_at)]);
    if (license.status === 'revoked' && license.revoke_reason) rows.push(['Motivo de revocación', license.revoke_reason]);
    if (license.amount !== null) rows.push(['Monto', `${license.currency} ${Number(license.amount).toLocaleString('es-VE', { minimumFractionDigits: 2 })}`]);
    if (license.renewed_from_id) rows.push(['Tipo', 'Renovación de licencia anterior']);

    // Caja de datos
    const boxHeight = rows.length * 22 + 24;
    doc.roundedRect(M, boxTop, W - M * 2, boxHeight, 8).fillAndStroke('#f8fafc', LINE);
    let ry = boxTop + 14;
    rows.forEach(([k, v], i) => {
      doc.fillColor(MUTED).font('Helvetica').fontSize(8.5).text(k.toUpperCase(), M + 16, ry, { width: 170 });
      doc.fillColor(INK).font('Helvetica-Bold').fontSize(9.5).text(v, M + 190, ry, { width: W - M * 2 - 210 });
      ry += 22;
      if (i < rows.length - 1) {
        doc.moveTo(M + 16, ry - 8).lineTo(W - M - 16, ry - 8).strokeColor('#e2e8f0').lineWidth(0.5).stroke();
      }
    });
    y = boxTop + boxHeight + 26;

    // ---------- Nota legal ----------
    doc.fillColor(MUTED).font('Helvetica-Oblique').fontSize(8.5)
      .text(
        'Esta constancia acredita la vigencia de la licencia indicada al momento de su emisión. El estado y la validez pueden ser consultados en cualquier momento a través de la API de validación de licencias de Gravity Labs. Documento generado electrónicamente; no requiere firma autógrafa adicional.',
        M, y, { width: W - M * 2, lineGap: 2 },
      );
    y = doc.y + 30;

    // ---------- Bloque de firma ----------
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
      .text(operator?.full_name ?? 'Pendiente de firma', signX, y + 70, { width: 240, align: 'center' });
    doc.fillColor(MUTED).font('Helvetica').fontSize(8.5)
      .text(operator?.job_title ?? 'Administración de Licencias', signX, y + 84, { width: 240, align: 'center' })
      .text('Gravity Labs', signX, y + 96, { width: 240, align: 'center' })
      .text(`Fecha de aprobación: ${fmtDate(new Date().toISOString(), true)}`, signX, y + 108, { width: 240, align: 'center' });

    // ---------- Pie ----------
    const footerY = doc.page.height - 70;
    doc.moveTo(M, footerY).lineTo(W - M, footerY).strokeColor(LINE).lineWidth(0.7).stroke();
    doc.fillColor('#94a3b8').font('Helvetica').fontSize(7.5)
      .text(
        `Verificación: ${fingerprint(license)}  ·  gravitylabs · Licencia ${license.license_key}  ·  Página 1 de 1`,
        M, footerY + 12, { width: W - M * 2, align: 'center' },
      );

    doc.end();
  });
}
