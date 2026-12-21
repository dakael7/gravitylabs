'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { MonitorSmartphone } from 'lucide-react';
import { deactivateLicenseDevice } from '../../actions';
import { fmtDateTime, type DeviceConnection } from '../../lib';

export interface DeviceRow {
  id: string;
  device_id: string;
  device_name: string | null;
  status: 'active' | 'inactive';
  activated_at: string;
  last_seen_at: string | null;
  deactivated_at: string | null;
  deactivate_reason: string | null;
  connection: DeviceConnection;
}

const CONNECTION_LABELS: Record<DeviceConnection, string> = {
  online: 'En línea',
  offline: 'Sin señal',
  inactive: 'Inactivo',
};

const CONNECTION_STYLES: Record<DeviceConnection, string> = {
  online: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
  offline: 'bg-amber-500/15 text-amber-300 border-amber-400/30',
  inactive: 'bg-zinc-500/15 text-zinc-400 border-zinc-400/30',
};

export function DevicesSection({
  licenseId,
  devices,
  maxDevices,
  isAdmin,
}: {
  licenseId: string;
  devices: DeviceRow[];
  maxDevices: number;
  isAdmin: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const activeCount = devices.filter((d) => d.status === 'active').length;

  function deactivate(deviceRowId: string) {
    const reason = window.prompt('Motivo de la desactivación (opcional):') ?? '';
    startTransition(async () => {
      try {
        await deactivateLicenseDevice(licenseId, deviceRowId, reason || undefined);
        router.refresh();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Error');
      }
    });
  }

  return (
    <section>
      <h2 className="font-display mb-3 flex items-center gap-2 text-lg font-semibold text-bone">
        <MonitorSmartphone size={18} className="text-indigo-bright" />
        Dispositivos
        <span className="text-sm font-normal text-muted">
          ({activeCount}/{maxDevices} activos)
        </span>
      </h2>
      <div className="glass-card overflow-x-auto">
        {devices.length === 0 ? (
          <p className="px-5 py-6 text-sm text-muted">
            Ningún dispositivo ha activado esta licencia todavía. El software la activa
            en el equipo del cliente vía la API de dispositivos.
          </p>
        ) : (
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-space-border text-left text-xs uppercase tracking-wider text-muted">
                <th className="px-4 py-3">Dispositivo</th>
                <th className="px-4 py-3">Conexión</th>
                <th className="px-4 py-3">Última señal</th>
                <th className="px-4 py-3">Activado</th>
                {isAdmin && <th className="px-4 py-3 text-right">Acciones</th>}
              </tr>
            </thead>
            <tbody>
              {devices.map((d) => (
                <tr key={d.id} className="border-b border-space-border/50 last:border-0">
                  <td className="px-4 py-3">
                    <p className="font-medium text-bone">{d.device_name || '—'}</p>
                    <p className="font-mono text-[11px] text-muted">{d.device_id}</p>
                    {d.status === 'inactive' && d.deactivate_reason && (
                      <p className="text-[11px] text-muted">{d.deactivate_reason}</p>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full border px-2 py-0.5 text-xs ${CONNECTION_STYLES[d.connection]}`}>
                      {CONNECTION_LABELS[d.connection]}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-muted">{fmtDateTime(d.last_seen_at)}</td>
                  <td className="px-4 py-3 text-muted">{fmtDateTime(d.activated_at)}</td>
                  {isAdmin && (
                    <td className="px-4 py-3 text-right">
                      {d.status === 'active' && (
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => deactivate(d.id)}
                          className="btn btn-secondary !px-2.5 !py-1 !text-xs !text-red-300"
                        >
                          Desactivar
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {error && <p className="border-t border-space-border px-5 py-3 text-xs text-red-300">{error}</p>}
      </div>
    </section>
  );
}
