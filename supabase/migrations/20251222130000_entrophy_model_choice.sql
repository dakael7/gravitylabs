-- Preferencia de modelo/orquestación de Entrophy por operador.
-- 'auto' = orquestador decide; 'ensemble' = ensayo con 2 modelos;
-- cualquier otro valor = id de modelo del registry (ai-client.ts).
alter table public.entrophy_prefs
  add column if not exists model_choice text not null default 'auto';
