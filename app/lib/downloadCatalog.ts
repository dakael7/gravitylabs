import { createClient } from './supabase/server';
import type { SuiteDef } from '../components/Downloads';

// ============================================================
// CATÁLOGO PÚBLICO DE DESCARGAS
// Lee download_suites/apps/releases desde Supabase. El RLS solo
// devuelve filas publicadas con builds activos para visitantes.
// Devuelve null si no hay datos o falla la consulta → la landing
// usa su catálogo local de respaldo.
// ============================================================

interface SuiteRow {
  id: string;
  name: string;
  tagline: string;
  sort_order: number;
}
interface AppRow {
  id: string;
  suite_id: string;
  name: string;
  slug: string;
  tagline: string;
  category: string;
  icon_url: string | null;
  logo_url: string | null;
  status: 'available' | 'beta' | 'coming' | 'lts';
  sort_order: number;
}
interface ReleaseRow {
  id: string;
  app_id: string;
  platform: string;
  label: string;
  format: string;
  version: string;
  channel: string;
  file_url: string | null;
  external: boolean;
  button_label: string;
  size_label: string | null;
  checksum: string | null;
  notes: string | null;
  requirements: string | null;
  network: string | null;
  hardware: string | null;
  signed: boolean;
  is_default: boolean;
  sort_order: number;
  published_at: string | null;
}

function fmtDate(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('es-VE', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export async function fetchPublicDownloadCatalog(): Promise<SuiteDef[] | null> {
  try {
    const supabase = await createClient();
    const [{ data: suites }, { data: apps }, { data: releases }] = await Promise.all([
      supabase.from('download_suites').select('*').order('sort_order'),
      supabase
        .from('download_apps')
        .select('*')
        .eq('visibility', 'published')
        .order('sort_order'),
      supabase.from('download_releases').select('*').eq('is_active', true),
    ]);
    if (!suites?.length || !apps?.length) return null;

    const releasesByApp = new Map<string, ReleaseRow[]>();
    for (const r of (releases ?? []) as ReleaseRow[]) {
      if (!r.file_url) continue;
      const list = releasesByApp.get(r.app_id) ?? [];
      list.push(r);
      releasesByApp.set(r.app_id, list);
    }

    const result: SuiteDef[] = [];
    for (const s of suites as SuiteRow[]) {
      const suiteApps = (apps as AppRow[])
        .filter((a) => a.suite_id === s.id)
        .map((a) => {
          const rels = releasesByApp.get(a.id) ?? [];
          const byPlatform: SuiteDef['apps'][number]['releases'] = {};
          for (const r of rels) {
            const platform = r.platform as keyof typeof byPlatform;
            const arr = (byPlatform[platform] ??= []);
            arr.push({
              id: r.id,
              label: r.label || r.format || r.version,
              format: r.format || r.label,
              href: r.file_url!,
              external: r.external || undefined,
              buttonLabel: r.button_label || 'Descargar',
              version: r.version,
              size: r.size_label ?? '—',
              date: fmtDate(r.published_at),
              channel: r.channel,
              checksum: r.checksum ?? undefined,
              notes: r.notes ?? undefined,
              requirements: r.requirements ?? undefined,
              network: r.network ?? undefined,
              hardware: r.hardware ?? undefined,
              signed: r.signed || undefined,
            });
          }
          // default primero, luego sort_order
          for (const key of Object.keys(byPlatform) as (keyof typeof byPlatform)[]) {
            byPlatform[key]!.sort((x, y) => {
              const rx = rels.find((r) => r.id === x.id);
              const ry = rels.find((r) => r.id === y.id);
              if (rx?.is_default !== ry?.is_default) return rx?.is_default ? -1 : 1;
              return (rx?.sort_order ?? 0) - (ry?.sort_order ?? 0);
            });
          }
          return {
            id: a.slug,
            name: a.name,
            tagline: a.tagline,
            status: a.status,
            category: a.category,
            icon: a.icon_url ?? undefined,
            logo: a.logo_url ?? undefined,
            releases: byPlatform,
          };
        })
        .filter((a) => Object.keys(a.releases).length > 0);
      if (suiteApps.length > 0) {
        result.push({
          id: s.id,
          name: s.name,
          tagline: s.tagline,
          apps: suiteApps,
        });
      }
    }
    return result.length > 0 ? result : null;
  } catch {
    return null;
  }
}
