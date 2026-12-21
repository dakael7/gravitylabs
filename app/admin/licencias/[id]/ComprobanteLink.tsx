'use client';

import { getComprobanteUrl } from '../../components/upload';

export function ComprobanteLink({ path }: { path: string }) {
  return (
    <button
      type="button"
      className="text-indigo-bright hover:underline"
      onClick={async () => {
        const url = await getComprobanteUrl(path);
        if (url) window.open(url, '_blank');
      }}
    >
      Ver comprobante
    </button>
  );
}
