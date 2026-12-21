import type { SupabaseClient } from '@supabase/supabase-js';

// Garantiza que la sesión tenga AAL2 (segundo factor verificado).
// Si ya está en aal2 retorna true sin pedir código.
// Si no, usa `code` para hacer challenge + verify del factor TOTP.
export async function ensureAal2(
  supabase: SupabaseClient,
  code?: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { data: aal, error: aalErr } =
    await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aalErr) return { ok: false, error: aalErr.message };
  if (aal?.currentLevel === 'aal2') return { ok: true };

  const { data: factors, error: fErr } = await supabase.auth.mfa.listFactors();
  if (fErr) return { ok: false, error: fErr.message };
  const factor = factors?.totp?.find((f) => f.status === 'verified');
  if (!factor) {
    return {
      ok: false,
      error: 'No tienes un factor TOTP verificado. Configúralo en "Mi perfil / 2FA".',
    };
  }
  if (!code || code.length !== 6) {
    return { ok: false, error: 'Se requiere el código de 6 dígitos de tu Authenticator.' };
  }

  // challengeAndVerify crea el challenge y lo verifica en un solo paso
  const { error: vErr } = await supabase.auth.mfa.challengeAndVerify({
    factorId: factor.id,
    code,
  });
  if (vErr) return { ok: false, error: 'Código TOTP inválido o expirado.' };

  // Tras verificar, la sesión sube a aal2
  return { ok: true };
}
