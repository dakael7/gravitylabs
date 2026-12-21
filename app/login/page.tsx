import type { Metadata } from 'next';
import { LoginForm } from './LoginForm';

export const metadata: Metadata = {
  title: 'Acceso · Gravity Labs Admin',
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  return (
    <main className="flex min-h-dvh items-center justify-center bg-space px-4">
      <div className="glass-card w-full max-w-sm p-8">
        <p className="overline mb-2">Gravity Labs</p>
        <h1 className="font-display text-2xl font-bold text-bone">Panel de Licencias</h1>
        <p className="mt-1 text-sm text-muted">VELVET · acceso de operadores</p>
        <LoginForm next={next ?? '/admin'} />
      </div>
    </main>
  );
}
