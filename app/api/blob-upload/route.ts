import { handleUpload } from '@vercel/blob/client';
import { requireOperator } from '@/app/admin/actions';
import { logDebug } from '@/app/admin/lib/debugLog';

// Endpoint de tokens para uploads directos a Vercel Blob.
// Solo operadores autenticados del panel pueden subir archivos;
// el pathname debe vivir bajo "descargas/".
export async function POST(request: Request) {
  try {
    await requireOperator();
  } catch {
    await logDebug('blob-upload', 'warn', 'Token de subida rechazado: operador no autorizado');
    return Response.json({ error: 'No autorizado' }, { status: 401 });
  }

  const body = await request.json();
  try {
    const result = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        if (!pathname.startsWith('descargas/')) {
          throw new Error('Ruta de blob no permitida');
        }
        return {
          allowedContentTypes: [
            'image/*',
            'application/vnd.android.package-archive',
            'application/x-msdownload',
            'application/x-msi',
            'application/zip',
            'application/x-apple-diskimage',
            'application/octet-stream',
          ],
          maximumSizeInBytes: 500 * 1024 * 1024,
          addRandomSuffix: false,
          allowOverwrite: false,
        };
      },
    });
    await logDebug('blob-upload', 'info', 'Token de subida generado', {
      pathname: body?.payload?.pathname,
    });
    return Response.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Error generando token';
    await logDebug('blob-upload', 'error', `Fallo generando token: ${message}`, {
      pathname: body?.payload?.pathname,
    });
    return Response.json({ error: message }, { status: 400 });
  }
}
