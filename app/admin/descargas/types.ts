// Tipos del catálogo de descargas (filas de Supabase)

export type DownloadPlatform =
  | 'windows'
  | 'android'
  | 'macos'
  | 'linux'
  | 'ios'
  | 'web';

export const DOWNLOAD_PLATFORMS: { id: DownloadPlatform; label: string }[] = [
  { id: 'windows', label: 'Windows' },
  { id: 'android', label: 'Android' },
  { id: 'macos', label: 'macOS' },
  { id: 'linux', label: 'Linux' },
  { id: 'ios', label: 'iOS' },
  { id: 'web', label: 'Web' },
];

export type AppStatus = 'available' | 'beta' | 'coming' | 'lts';
export type AppVisibility = 'draft' | 'published' | 'archived';

export interface DownloadSuite {
  id: string;
  name: string;
  tagline: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface DownloadApp {
  id: string;
  suite_id: string;
  name: string;
  slug: string;
  tagline: string;
  category: string;
  icon_url: string | null;
  logo_url: string | null;
  status: AppStatus;
  visibility: AppVisibility;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface DownloadRelease {
  id: string;
  app_id: string;
  platform: DownloadPlatform;
  label: string;
  format: string;
  version: string;
  channel: string;
  file_url: string | null;
  external: boolean;
  button_label: string;
  size_label: string | null;
  size_bytes: number | null;
  checksum: string | null;
  notes: string | null;
  requirements: string | null;
  network: string | null;
  hardware: string | null;
  signed: boolean;
  is_active: boolean;
  is_default: boolean;
  sort_order: number;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}
