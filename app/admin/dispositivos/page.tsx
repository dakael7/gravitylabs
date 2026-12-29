import Link from 'next/link';
import { createClient } from '@/app/lib/supabase/server';
import { fmtDateTime } from '../lib';

interface DeviceViewRow {
  id: string;
  license_id: string;
  device_id: string;
  device_name: string | null;
  status: 'active' | 'inactive';
  activated_at: string;
  last_seen_at: string | null;
  deactivated_at: string | null;
  connection: 'online' | 'offline' | 'inactive';
  license_key: string;
  license_expires_at: string;
  license_status: string;
  client_name: string;
  client_rif: string;
  product_name: string;
  product_code: string;
}

const CONNECTION_LABELS: Record<DeviceViewRow['connection'], string> = {
  online: 'En línea',
  offline: 'Sin señal',
  inactive: 'Inactivo',
};

const CONNECTION_STYLES: Record<DeviceViewRow['connection'], string> = {
  online: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
  offline: 'bg-amber-500/15 text-amber-300 border-amber-400/30',
  inactive: 'bg-zinc-500/15 text-zinc-400 border-zinc-400/30',
};

export default async function DispositivosPage() {
  const supabase = await createClient();

  const { data: devices } = await supabase
    .from('v_devices')
    .select('*')
    .order('last_seen_at', { ascending: false, nullsFirst: false })
    .limit(500);

  const rows = (devices ?? []) as DeviceViewRow[];
  const counts = {
    online: rows.filter((d) => d.connection === 'online').length,
    offline: rows.filter((d) => d.connection === 'offline').length,
    inactive: rows.filter((d) => d.connection === 'inactive').length,
  };

  return (
    <div className="space-y-6">
      <header>
        <p className="overline">Operación</p>
        <h1 className="font-display mt-1 text-3xl font-bold text-bone">Dispositivos</h1>
        <p className="mt-1 text-sm text-muted">
          Equipos con licencia activada. El software reporta su estado periódicamente
          (heartbeat); se considera <strong className="text-bone">en línea</strong> mientras su
          última señal esté dentro del umbral configurado.
        </p>
      </header>

      <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-3">
        {([
          ['En línea', counts.online, 'text-emerald-300'],
          ['Sin señal', counts.offline, 'text-amber-300'],
          ['Inactivos', counts.inactive, 'text-muted'],
        ] as const).map(([label, value, cls]) => (
          <div key={label} className="glass-card p-4">
            <p className={`font-display text-2xl font-bold ${cls}`}>{value}</p>
            <p className="text-xs text-muted">{label}</p>
          </div>
        ))}
      </div>

      <div className="glass-card overflow-x-auto">
        <table className="w-full min-w-[820px] text-sm">
          <thead>
            <tr className="border-b border-space-border text-left text-xs uppercase tracking-wider text-muted">
              <th className="px-4 py-3">Dispositivo</th>
              <th className="px-4 py-3">Licencia</th>
              <th className="px-4 py-3">Cliente</th>
              <th className="px-4 py-3">Producto</th>
              <th className="px-4 py-3">Conexión</th>
              <th className="px-4 py-3">Última señal</th>
              <th className="px-4 py-3">Activado</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={7} className="px-4 py-8 text-center text-muted">Sin dispositivos activados todavía.</td></tr>
            )}
            {rows.map((d) => (
              <tr key={d.id} className="border-b border-space-border/50 last:border-0">
                <td className="px-4 py-3">
                  <p className="font-medium text-bone">{d.device_name || '—'}</p>
                  <p className="font-mono text-[11px] text-muted">{d.device_id}</p>
                </td>
                <td className="px-4 py-3">
                  <Link href={`/admin/licencias/${d.license_id}`} className="font-mono text-xs text-indigo-bright hover:underline">
                    {d.license_key}
                  </Link>
                </td>
                <td className="px-4 py-3">
                  <p className="text-bone">{d.client_name}</p>
                  <p className="text-xs text-muted">{d.client_rif}</p>
                </td>
                <td className="px-4 py-3 text-muted">{d.product_name}</td>
                <td className="px-4 py-3">
                  <span className={`rounded-full border px-2 py-0.5 text-xs ${CONNECTION_STYLES[d.connection]}`}>
                    {CONNECTION_LABELS[d.connection]}
                  </span>
                </td>
                <td className="px-4 py-3 text-muted">{fmtDateTime(d.last_seen_at)}</td>
                <td className="px-4 py-3 text-muted">{fmtDateTime(d.activated_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
