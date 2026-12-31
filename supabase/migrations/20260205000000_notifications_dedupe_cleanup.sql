-- Limpieza de duplicados históricos: conserva solo la notificación
-- más reciente por dedupe_key (leída o no). Las filas sin dedupe_key
-- (notificaciones únicas) no se tocan.
delete from public.admin_notifications a
using public.admin_notifications b
where a.dedupe_key is not null
  and a.dedupe_key = b.dedupe_key
  and a.created_at < b.created_at;
