'use client';

import { Download } from 'lucide-react';

export function CertificadoButton({ licenseId, licenseKey }: { licenseId: string; licenseKey: string }) {
  return (
    <a
      href={`/admin/licencias/${licenseId}/certificado`}
      className="btn btn-secondary !py-2 !text-xs"
      download={`constancia-${licenseKey}.pdf`}
    >
      <Download size={14} /> Constancia PDF
    </a>
  );
}
