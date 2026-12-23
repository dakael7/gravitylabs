import { readFile } from 'fs/promises';
import path from 'path';
import { createClient } from '@/app/lib/supabase/server';
import { buildQuotePdf } from '../../../lib/quote-pdf';
import type { CertificateOperator } from '../../../lib/certificate';
import { getQuote } from '../../../actions';

// GET /admin/cotizaciones/[id]/pdf → descarga la cotización PDF
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return new Response('No autenticado', { status: 401 });

  const { data: me } = await supabase.from('operators').select('active').eq('id', user.id).single();
  if (!me?.active) return new Response('Operador inactivo', { status: 403 });

  const data = await getQuote(id);
  if (!data) return new Response('Cotización no encontrada', { status: 404 });
  const { quote, items } = data;

  // Firma del operador que elaboró la cotización
  let quoteOperator: CertificateOperator | null = null;
  const signerId = quote.sent_by ?? quote.created_by;
  if (signerId) {
    const { data: signer } = await supabase
      .from('operators')
      .select('full_name, email, job_title, signature_path')
      .eq('id', signerId)
      .single();
    if (signer) {
      let signaturePng: Buffer | null = null;
      if (signer.signature_path) {
        const { data: signed } = await supabase.storage
          .from('firmas')
          .createSignedUrl(signer.signature_path, 60);
        if (signed?.signedUrl) {
          const res = await fetch(signed.signedUrl);
          if (res.ok) signaturePng = Buffer.from(await res.arrayBuffer());
        }
      }
      quoteOperator = {
        full_name: signer.full_name || signer.email,
        email: signer.email,
        job_title: signer.job_title || 'Departamento Comercial',
        signature_png: signaturePng,
      };
    }
  }

  let logoPng: Buffer | null = null;
  try {
    logoPng = await readFile(path.join(process.cwd(), 'public/images/res/logo_gl.png'));
  } catch {
    logoPng = null;
  }

  let pdf: Buffer;
  try {
    pdf = await buildQuotePdf(quote, items, quoteOperator, logoPng);
  } catch (err) {
    console.error('quote pdf generation failed', err);
    return new Response(
      `Error generando la cotización: ${err instanceof Error ? err.message : 'desconocido'}`,
      { status: 500 },
    );
  }

  return new Response(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="cotizacion-${quote.quote_number}.pdf"`,
      'Cache-Control': 'no-store',
    },
  });
}
