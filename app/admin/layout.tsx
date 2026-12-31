import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  LayoutDashboard,
  Users,
  KeyRound,
  Receipt,
  ShieldCheck,
  UserCog,
  KeySquare,
  Package,
  MonitorSmartphone,
  Download,
  BarChart3,
  Bug,
  FileText,
  Sparkles,
  MessagesSquare,
  type LucideIcon,
} from 'lucide-react';
import { createClient } from '@/app/lib/supabase/server';
import { LogoutButton } from './components/LogoutButton';
import { ThemeToggle } from './components/ThemeToggle';
import { MainArea } from './components/MainArea';
import { MobileBottomNav } from './components/MobileBottomNav';
import { EntrophyFastChat } from './components/EntrophyFastChat';
import { UploadJobsBar } from './components/UploadJobsBar';
import { NotificationBell } from './components/NotificationBell';
import { HealthPing } from './components/HealthPing';
import { ROLE_LABELS } from './lib';


const NAV: { href: string; label: string; icon: LucideIcon; iconName: string; adminOnly?: boolean }[] = [
  { href: '/admin', label: 'Panel', icon: LayoutDashboard, iconName: 'LayoutDashboard' },
  { href: '/admin/asistente', label: 'Entrophy', icon: Sparkles, iconName: 'Sparkles' },
  { href: '/admin/clientes', label: 'Clientes', icon: Users, iconName: 'Users' },
  { href: '/admin/licencias', label: 'Licencias', icon: KeyRound, iconName: 'KeyRound' },
  { href: '/admin/cotizaciones', label: 'Cotizaciones', icon: FileText, iconName: 'FileText' },
  { href: '/admin/workspace', label: 'Workspace', icon: MessagesSquare, iconName: 'MessagesSquare' },
  { href: '/admin/cobranza', label: 'Cobranza', icon: Receipt, iconName: 'Receipt' },
  { href: '/admin/dispositivos', label: 'Dispositivos', icon: MonitorSmartphone, iconName: 'MonitorSmartphone' },
  { href: '/admin/descargas', label: 'Descargas', icon: Download, iconName: 'Download' },
  { href: '/admin/productos', label: 'Productos', icon: Package, iconName: 'Package' },
  { href: '/admin/reportes', label: 'Reportes', icon: BarChart3, iconName: 'BarChart3', adminOnly: true },
  { href: '/admin/api-keys', label: 'API de validación', icon: KeySquare, iconName: 'KeySquare', adminOnly: true },
  { href: '/admin/operadores', label: 'Operadores', icon: UserCog, iconName: 'UserCog', adminOnly: true },
  { href: '/admin/debug', label: 'Debug', icon: Bug, iconName: 'Bug', adminOnly: true },
  { href: '/admin/perfil', label: 'Mi perfil / 2FA', icon: ShieldCheck, iconName: 'ShieldCheck' },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: operator } = await supabase
    .from('operators')
    .select('full_name, email, role, active')
    .eq('id', user.id)
    .single();

  if (!operator?.active) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-space px-4">
        <div className="glass-card max-w-md p-8 text-center">
          <h1 className="font-display text-xl font-bold text-bone">Cuenta no autorizada</h1>
          <p className="mt-2 text-sm text-muted">
            Tu usuario no está registrado como operador activo. Contacta a un administrador.
          </p>
          <div className="mt-4">
            <LogoutButton />
          </div>
        </div>
      </main>
    );
  }

  const nav = NAV.filter((item) => !item.adminOnly || operator.role === 'admin');

  return (
    <div className="flex min-h-dvh overflow-x-hidden bg-space">
      <aside className="fixed inset-y-0 left-0 z-20 flex w-60 flex-col border-r border-space-border bg-space-deep/80 backdrop-blur-xl max-lg:hidden">
        <div className="border-b border-space-border px-5 py-5">
          <p className="overline">Gravity Labs</p>
          <p className="font-display text-lg font-bold text-bone">Panel Gravity Labs</p>
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto p-3">
          {nav.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-muted transition-colors hover:bg-white/5 hover:text-bone"
            >
              <Icon size={18} strokeWidth={1.8} />
              {label}
            </Link>
          ))}
        </nav>
        <div className="border-t border-space-border p-4">
          <p className="truncate text-sm font-medium text-bone">
            {operator.full_name || operator.email}
          </p>
          <p className="text-xs text-muted">
            {ROLE_LABELS[operator.role as keyof typeof ROLE_LABELS] ?? operator.role}
          </p>
          <div className="mt-2 flex items-center gap-1">
            <ThemeToggle />
            <LogoutButton />
          </div>
        </div>
      </aside>

      {/* Nav móvil inferior fija */}
      <MobileBottomNav
        items={nav.map(({ href, label, iconName }) => ({ href, label, icon: iconName }))}
        userName={operator.full_name || operator.email}
        userRole={ROLE_LABELS[operator.role as keyof typeof ROLE_LABELS] ?? operator.role}
      />

      <MainArea>{children}</MainArea>
      <EntrophyFastChat />
      <UploadJobsBar />
      <NotificationBell />
      <HealthPing />
    </div>
  );
}
