-- ============================================================
-- Migración 002: roles administrador/analista + aprobación de
-- licencias + firma digital del operador + bucket de firmas.
-- Solo agrega valores a enums y columnas; los literales nuevos
-- se usan en la migración siguiente (misma transacción unsafe).
-- ============================================================

alter type public.operator_role add value if not exists 'analyst';
alter type public.license_record_status add value if not exists 'pending';
alter type public.license_event_action add value if not exists 'submitted';
alter type public.license_event_action add value if not exists 'approved';
alter type public.license_event_action add value if not exists 'rejected';

-- Firma digital y cargo del operador (para certificados)
alter table public.operators
  add column if not exists signature_path text,
  add column if not exists job_title text not null default 'Analista de Licencias';

-- Bucket privado para firmas (PNG 1:1)
insert into storage.buckets (id, name, public)
values ('firmas', 'firmas', false)
on conflict (id) do nothing;

create policy firmas_read on storage.objects
  for select to authenticated using (bucket_id = 'firmas' and public.is_operator());
create policy firmas_insert on storage.objects
  for insert to authenticated with check (
    bucket_id = 'firmas' and public.is_operator() and (storage.foldername(name))[1] = auth.uid()::text
  );
create policy firmas_update on storage.objects
  for update to authenticated using (
    bucket_id = 'firmas' and public.is_operator() and (storage.foldername(name))[1] = auth.uid()::text
  );
create policy firmas_delete on storage.objects
  for delete to authenticated using (
    bucket_id = 'firmas' and public.is_operator() and (storage.foldername(name))[1] = auth.uid()::text
  );
