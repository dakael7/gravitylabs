'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { LogOut, Moon, PanelLeftClose, PanelLeftOpen, Sun } from 'lucide-react';
import BrandLogo from '@/app/components/BrandLogo';
import { createClient } from '@/app/lib/supabase/client';
import { LogoutButton } from './LogoutButton';
import { ThemeToggle } from './ThemeToggle';
import { ICONS } from './MobileBottomNav';
import { useSidebar } from './SidebarContext';

// Sidebar izquierda del panel admin: expandida (w-60) o rail de solo
// iconos (w-[68px]) según el estado compartido de SidebarContext.
// En modo rail cada control muestra un tooltip flotante a la derecha
// (renderizado fuera del área con scroll para no ser recortado).

export interface SidebarItem {
  href: string;
  label: string;
  iconName: string;
}

export function AdminSidebar({
  items,
  userName,
  userRole,
}: {
  items: SidebarItem[];
  userName: string;
  userRole: string;
}) {
  const { collapsed, toggle } = useSidebar();
  const pathname = usePathname();
  const router = useRouter();
  // Tooltip del rail: {texto, posición vertical} — se posiciona con
  // `fixed` para no quedar recortado por el overflow-y-auto del nav.
  const [tip, setTip] = useState<{ label: string; top: number } | null>(null);
  // Espejo local del tema para el botón de solo-icono del footer
  // (misma lógica que ThemeToggle, sin modificar ese componente).
  const [light, setLight] = useState(false);

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      setLight(document.documentElement.dataset.theme === 'light');
    });
    return () => cancelAnimationFrame(id);
  }, []);

  const showTip = (label: string, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    setTip({ label, top: r.top + r.height / 2 });
  };
  const hideTip = () => setTip(null);

  const isActive = (href: string) =>
    href === '/admin' ? pathname === '/admin' : pathname.startsWith(href);

  // Iniciales para el avatar del footer en modo rail.
  const initials = userName
    .trim()
    .split(/\s+/)
    .map((w) => w[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();

  const toggleTheme = () => {
    const next = !light;
    setLight(next);
    document.documentElement.dataset.theme = next ? 'light' : 'dark';
    try {
      localStorage.setItem('gl-theme', next ? 'light' : 'dark');
    } catch {
      /* modo privado */
    }
  };

  const doLogout = async () => {
    await createClient().auth.signOut();
    router.push('/login');
    router.refresh();
  };

  // Tooltip flotante del rail (solo tiene sentido cuando collapsed).
  const railTip =
    collapsed && tip ? (
      <div
        className="pointer-events-none fixed z-50 -translate-y-1/2 rounded-lg border border-space-border bg-space-deep px-2.5 py-1.5 text-[11px] font-medium text-bone shadow-xl"
        style={{ left: 76, top: tip.top }}
        role="tooltip"
      >
        {tip.label}
      </div>
    ) : null;

  return (
    <>
      {railTip}
      <aside
        className={`fixed inset-y-0 left-0 z-20 flex flex-col border-r border-space-border bg-space-deep/80 backdrop-blur-xl transition-[width] duration-200 ease-out max-lg:hidden ${
          collapsed ? 'w-[68px]' : 'w-60'
        }`}
      >
        {/* Cabecera: marca + botón de colapsar/expandir */}
        <div
          className={`border-b border-space-border ${
            collapsed ? 'flex flex-col items-center gap-2 px-2 py-4' : 'flex items-start justify-between px-5 py-5'
          }`}
        >
          {collapsed ? (
            <>
              <BrandLogo size={36} />
              <button
                type="button"
                onClick={toggle}
                aria-label="Expandir menú"
                title="Expandir menú"
                className="rounded-lg p-1.5 text-muted transition-colors hover:bg-white/5 hover:text-bone"
              >
                <PanelLeftOpen size={16} />
              </button>
            </>
          ) : (
            <>
              <div className="min-w-0">
                <p className="overline">Gravity Labs</p>
                <p className="font-display text-lg font-bold text-bone">Panel Gravity Labs</p>
              </div>
              <button
                type="button"
                onClick={toggle}
                aria-label="Colapsar menú"
                title="Colapsar menú"
                className="rounded-lg p-1.5 text-muted transition-colors hover:bg-white/5 hover:text-bone"
              >
                <PanelLeftClose size={16} />
              </button>
            </>
          )}
        </div>

        {/* Módulos: expandido = icono + etiqueta; rail = solo icono
            centrado con tooltip flotante al hover/focus. */}
        <nav className="flex-1 space-y-1 overflow-y-auto p-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {items.map(({ href, label, iconName }) => {
            const Icon = ICONS[iconName] ?? ICONS.LayoutDashboard;
            const active = isActive(href);
            const tipProps = collapsed
              ? {
                  onMouseEnter: (e: React.MouseEvent<HTMLElement>) => showTip(label, e.currentTarget),
                  onMouseLeave: hideTip,
                  onFocus: (e: React.FocusEvent<HTMLElement>) => showTip(label, e.currentTarget),
                  onBlur: hideTip,
                }
              : {};
            return (
              <Link
                key={href}
                href={href}
                aria-label={collapsed ? label : undefined}
                className={
                  collapsed
                    ? `mx-auto flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${
                        active
                          ? 'bg-[#a3b545]/15 text-[#cfe08a]'
                          : 'text-muted hover:bg-white/5 hover:text-bone'
                      }`
                    : `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors ${
                        active
                          ? 'bg-[#a3b545]/12 font-medium text-[#cfe08a]'
                          : 'text-muted hover:bg-white/5 hover:text-bone'
                      }`
                }
                {...tipProps}
              >
                <Icon size={collapsed ? 18 : 18} strokeWidth={active ? 2 : 1.8} />
                {!collapsed && <span className="truncate">{label}</span>}
              </Link>
            );
          })}
        </nav>

        {/* Footer de usuario */}
        <div className="border-t border-space-border p-4">
          {collapsed ? (
            <div className="flex flex-col items-center gap-2">
              {/* Avatar con iniciales + tooltip "Nombre · Rol" */}
              <div
                className="flex h-10 w-10 cursor-default items-center justify-center rounded-full border border-[#a3b545]/30 bg-[#a3b545]/12 text-xs font-bold text-[#cfe08a]"
                onMouseEnter={(e) => showTip(`${userName} · ${userRole}`, e.currentTarget)}
                onMouseLeave={hideTip}
                onFocus={(e) => showTip(`${userName} · ${userRole}`, e.currentTarget)}
                onBlur={hideTip}
                tabIndex={0}
                role="img"
                aria-label={`${userName} · ${userRole}`}
              >
                {initials || 'GL'}
              </div>
              {/* Tema y sesión como botones de solo icono */}
              <button
                type="button"
                onClick={toggleTheme}
                onMouseEnter={(e) => showTip(light ? 'Tema oscuro' : 'Tema claro', e.currentTarget)}
                onMouseLeave={hideTip}
                onFocus={(e) => showTip(light ? 'Tema oscuro' : 'Tema claro', e.currentTarget)}
                onBlur={hideTip}
                aria-label={light ? 'Cambiar a tema oscuro' : 'Cambiar a tema claro'}
                className="flex h-10 w-10 items-center justify-center rounded-xl text-muted transition-colors hover:bg-white/5 hover:text-bone"
              >
                {light ? <Moon size={17} /> : <Sun size={17} />}
              </button>
              <button
                type="button"
                onClick={doLogout}
                onMouseEnter={(e) => showTip('Cerrar sesión', e.currentTarget)}
                onMouseLeave={hideTip}
                onFocus={(e) => showTip('Cerrar sesión', e.currentTarget)}
                onBlur={hideTip}
                aria-label="Cerrar sesión"
                className="flex h-10 w-10 items-center justify-center rounded-xl text-muted transition-colors hover:bg-white/5 hover:text-red-300"
              >
                <LogOut size={17} />
              </button>
            </div>
          ) : (
            <>
              <p className="truncate text-sm font-medium text-bone">{userName}</p>
              <p className="text-xs text-muted">{userRole}</p>
              <div className="mt-2 flex items-center gap-1">
                <ThemeToggle />
                <LogoutButton />
              </div>
            </>
          )}
        </div>
      </aside>
    </>
  );
}
