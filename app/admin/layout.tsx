import { redirect } from 'next/navigation';
import { createClient } from '@/app/lib/supabase/server';
import { AdminSidebar } from './components/AdminSidebar';
import { SidebarProvider } from './components/SidebarContext';
import { LogoutButton } from './components/LogoutButton';
import { MainArea } from './components/MainArea';
import { MobileBottomNav } from './components/MobileBottomNav';
import { EntrophyFastChat } from './components/EntrophyFastChat';
import { UploadJobsBar } from './components/UploadJobsBar';
import { NotificationBell } from './components/NotificationBell';
import { HealthPing } from './components/HealthPing';
import { ROLE_LABELS } from './lib';


const NAV: { href: string; label: string; iconName: string; adminOnly?: boolean }[] = [
  { href: '/admin', label: 'Panel', iconName: 'LayoutDashboard' },
  { href: '/admin/asistente', label: 'Entrophy', iconName: 'Sparkles' },
  { href: '/admin/clientes', label: 'Clientes', iconName: 'Users' },
  { href: '/admin/licencias', label: 'Licencias', iconName: 'KeyRound' },
  { href: '/admin/cotizaciones', label: 'Cotizaciones', iconName: 'FileText' },
  { href: '/admin/workspace', label: 'Workspace', iconName: 'MessagesSquare' },
  { href: '/admin/cobranza', label: 'Cobranza', iconName: 'Receipt' },
  { href: '/admin/dispositivos', label: 'Dispositivos', iconName: 'MonitorSmartphone' },
  { href: '/admin/descargas', label: 'Descargas', iconName: 'Download' },
  { href: '/admin/productos', label: 'Productos', iconName: 'Package' },
  { href: '/admin/reportes', label: 'Reportes', iconName: 'BarChart3', adminOnly: true },
  { href: '/admin/api-keys', label: 'API de validación', iconName: 'KeySquare', adminOnly: true },
  { href: '/admin/operadores', label: 'Operadores', iconName: 'UserCog', adminOnly: true },
  { href: '/admin/debug', label: 'Debug', iconName: 'Bug', adminOnly: true },
  { href: '/admin/perfil', label: 'Mi perfil / 2FA', iconName: 'ShieldCheck' },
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
  const userName = operator.full_name || operator.email;
  const userRole = ROLE_LABELS[operator.role as keyof typeof ROLE_LABELS] ?? operator.role;

  return (
    // Viewport móvil: h-dvh + overflow-hidden para que la nav
    // inferior y el composer no queden cortados por el 100vh
    // clásico de iOS; el contenido hace scroll interno en MainArea.
    // En desktop vuelve al flujo normal de documento.
    <div className="flex h-dvh overflow-hidden bg-space lg:h-auto lg:min-h-dvh lg:overflow-x-hidden">
      {/* Sidebar colapsable (rail de iconos) + margen sincronizado del
          área principal vía SidebarContext */}
      <SidebarProvider>
        <AdminSidebar
          items={nav.map(({ href, label, iconName }) => ({ href, label, iconName }))}
          userName={userName}
          userRole={userRole}
        />

        {/* Nav móvil inferior fija */}
        <MobileBottomNav
          items={nav.map(({ href, label, iconName }) => ({ href, label, icon: iconName }))}
          userName={userName}
          userRole={userRole}
        />

        <MainArea>{children}</MainArea>
      </SidebarProvider>
      <EntrophyFastChat />
      <UploadJobsBar />
      <NotificationBell />
      <HealthPing />
    </div>
  );
}
