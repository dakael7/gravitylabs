'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/app/lib/supabase/client';

export function LoginForm({ next }: { next: string }) {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const supabase = createClient();
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        setError('Credenciales inválidas o cuenta no confirmada.');
        return;
      }
      const dest =
        next.startsWith('/admin') && next !== '/admin/login' ? next : '/admin';
      router.push(dest);
      router.refresh();
    });
  }

  return (
    <form onSubmit={onSubmit} className="mt-6 flex flex-col gap-4">
      <label className="flex flex-col gap-1.5 text-sm text-muted">
        Email
        <input
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="rounded-xl border border-space-border bg-space-deep px-3 py-2.5 text-bone outline-none focus:border-indigo-primary"
          placeholder="operador@gravitylabs.com"
        />
      </label>
      <label className="flex flex-col gap-1.5 text-sm text-muted">
        Contraseña
        <input
          type="password"
          required
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="rounded-xl border border-space-border bg-space-deep px-3 py-2.5 text-bone outline-none focus:border-indigo-primary"
          placeholder="••••••••"
        />
      </label>
      {error && <p className="text-sm text-red-300">{error}</p>}
      <button type="submit" disabled={pending} className="btn btn-primary mt-2 w-full">
        {pending ? 'Entrando…' : 'Entrar'}
      </button>
      <p className="text-center text-xs text-muted">
        ¿Sin acceso? Contacta a un administrador para recibir una invitación.
      </p>
    </form>
  );
}
