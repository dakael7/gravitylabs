-- Elevación de datos sensibles POR CONVERSACIÓN con expiración.
-- Antes la IA se desbloqueaba con AAL2 de sesión (indefinido mientras
-- la sesión viviera). Ahora el TOTP solo desbloquea ESTA conversación
-- por 15 minutos.
alter table public.entrophy_chats
  add column if not exists sensitive_until timestamptz;
