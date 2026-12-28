-- Estrategia del orquestador multi-modelo por operador.
-- 'compare' (default) | 'synthesize' | 'refine' | 'sections' | 'split'
alter table public.entrophy_prefs
  add column if not exists orchestra_strategy text not null default 'compare';
