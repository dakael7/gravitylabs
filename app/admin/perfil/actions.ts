'use server';

import { createClient } from '@/app/lib/supabase/server';
import { revalidatePath } from 'next/cache';

type Result = { ok: true } | { ok: false; error: string };

// Datos básicos del propio perfil (nombre, apellido, nombre completo, cargo).
// RLS permite auto-update; el trigger operators_guard impide tocar rol/email/active.
export async function updateMyProfile(input: {
  first_name: string;
  last_name: string;
  full_name: string;
  job_title: string;
}): Promise<Result> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return { ok: false, error: 'No autenticado' };

    const fullName =
      input.full_name.trim() ||
      [input.first_name.trim(), input.last_name.trim()].filter(Boolean).join(' ');

    const { error } = await supabase
      .from('operators')
      .update({
        first_name: input.first_name.trim(),
        last_name: input.last_name.trim(),
        full_name: fullName,
        job_title: input.job_title.trim(),
      })
      .eq('id', user.id);
    if (error) return { ok: false, error: error.message };
    revalidatePath('/admin/perfil');
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Error inesperado' };
  }
}
