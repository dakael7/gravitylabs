import { readFile } from 'fs/promises';
import path from 'path';
import { createClient } from '@/app/lib/supabase/server';
import { buildLicenseCertificate, type CertificateOperator } from '../../../lib/certificate';
import type { License } from '../../../lib';

// GET /admin/licencias/[id]/certificado → descarga la constancia PDF
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return new Response('No autenticado', { status: 401 });

  const { data: me } = await supabase.from('operators').select('active').eq('id', user.id).single();
  if (!me?.active) return new Response('Operador inactivo', { status: 403 });

  const { data: license } = await supabase.from('v_licenses').select('*').eq('id', id).single();
  if (!license) return new Response('Licencia no encontrada', { status: 404 });
  const l = license as License;

  // Datos del aprobador (firma + cargo) si existe
  let certOperator: CertificateOperator | null = null;
  if (l.approved_by) {
    const { data: approver } = await supabase
      .from('operators')
      .select('full_name, email, job_title, signature_path')
      .eq('id', l.approved_by)
      .single();
    if (approver) {
      let signaturePng: Buffer | null = null;
      if (approver.signature_path) {
        const { data: signed } = await supabase.storage
          .from('firmas')
          .createSignedUrl(approver.signature_path, 60);
        if (signed?.signedUrl) {
          const res = await fetch(signed.signedUrl);
          if (res.ok) signaturePng = Buffer.from(await res.arrayBuffer());
        }
      }
      certOperator = {
        full_name: approver.full_name || approver.email,
        email: approver.email,
        job_title: approver.job_title || 'Administración de Licencias',
        signature_png: signaturePng,
      };
    }
  }

  // Logo corporativo (PNG en public/)
  let logoPng: Buffer | null = null;
  try {
    logoPng = await readFile(path.join(process.cwd(), 'public/images/res/logo_gl.png'));
  } catch {
    logoPng = null;
  }

  let pdf: Buffer;
  try {
    pdf = await buildLicenseCertificate(l, certOperator, logoPng);
  } catch (err) {
    console.error('certificate generation failed', err);
    return new Response(
      `Error generando el certificado: ${err instanceof Error ? err.message : 'desconocido'}`,
      { status: 500 },
    );
  }
  const filename = `constancia-${l.license_key}.pdf`;

  return new Response(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  });
}
