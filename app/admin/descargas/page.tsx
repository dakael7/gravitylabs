import { createClient } from '@/app/lib/supabase/server';
import { DescargasManager } from './DescargasManager';
import type { DownloadApp, DownloadRelease, DownloadSuite } from './types';

export default async function DescargasPage() {
  const supabase = await createClient();
  const [{ data: suites }, { data: apps }, { data: releases }] = await Promise.all([
    supabase.from('download_suites').select('*').order('sort_order'),
    supabase.from('download_apps').select('*').order('sort_order'),
    supabase.from('download_releases').select('*').order('sort_order'),
  ]);

  return (
    <div className="space-y-6">
      <header>
        <p className="overline">Contenido</p>
        <h1 className="font-display mt-1 text-3xl font-bold text-bone">
          Gestión de Aplicaciones y Descargas
        </h1>
        <p className="mt-1 text-sm text-muted">
          Catálogo público del modal de descargas de la landing. Los cambios se
          reflejan sin tocar código: publica apps, sube instaladores por
          plataforma y controla qué versiones están activas.
        </p>
      </header>
      <DescargasManager
        suites={(suites ?? []) as DownloadSuite[]}
        apps={(apps ?? []) as DownloadApp[]}
        releases={(releases ?? []) as DownloadRelease[]}
      />
    </div>
  );
}
