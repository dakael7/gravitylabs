'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard,
  Sparkles,
  Users,
  KeyRound,
  MoreHorizontal,
  X,
  FileText,
  MessagesSquare,
  Receipt,
  MonitorSmartphone,
  Download,
  Package,
  BarChart3,
  Bug,
  KeySquare,
  UserCog,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';
import { ThemeToggle } from './ThemeToggle';
import { LogoutButton } from './LogoutButton';

export interface MobileNavItem {
  href: string;
  label: string;
  icon: string;
}

// Registro iconName → componente Lucide, compartido con AdminSidebar.
export const ICONS: Record<string, LucideIcon> = {
  LayoutDashboard,
  Sparkles,
  Users,
  KeyRound,
  FileText,
  MessagesSquare,
  Receipt,
  MonitorSmartphone,
  Download,
  Package,
  BarChart3,
  Bug,
  KeySquare,
  UserCog,
  ShieldCheck,
};

const PRIMARY_HREFS = ['/admin', '/admin/asistente', '/admin/clientes', '/admin/licencias'];

export function MobileBottomNav({
  items,
  userName,
  userRole,
}: {
  items: MobileNavItem[];
  userName: string;
  userRole: string;
}) {
  const pathname = usePathname();
  const [moreOpen, setMoreOpen] = useState(false);

  const primary = PRIMARY_HREFS.map((href) => items.find((i) => i.href === href)).filter(
    (i): i is MobileNavItem => Boolean(i),
  );
  const secondary = items.filter((i) => !PRIMARY_HREFS.includes(i.href));

  const isActive = (href: string) =>
    href === '/admin' ? pathname === '/admin' : pathname.startsWith(href);

  const moreActive = secondary.some((i) => isActive(i.href));

  return (
    <>
      {/* Sheet de opciones adicionales ("Más") */}
      <div
        className={`fixed inset-0 z-50 transition-opacity duration-250 lg:hidden ${
          moreOpen ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
      >
        <button
          type="button"
          aria-label="Cerrar menú"
          onClick={() => setMoreOpen(false)}
          className="absolute inset-0 bg-black/70 backdrop-blur-sm"
        />
        <div
          className={`absolute inset-x-0 bottom-0 rounded-t-3xl border-t border-[#a3b545]/25 bg-[#080d18]/98 px-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-3 shadow-[0_-16px_50px_rgba(0,0,0,0.65)] backdrop-blur-2xl transition-transform duration-300 ease-out ${
            moreOpen ? 'translate-y-0' : 'translate-y-full'
          }`}
        >
          <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/15" />
          <div className="mb-4 flex items-center justify-between px-1">
            <div className="min-w-0">
              <p className="truncate font-display text-sm font-bold text-bone">{userName}</p>
              <p className="text-[11px] text-muted">{userRole}</p>
            </div>
            <button
              type="button"
              onClick={() => setMoreOpen(false)}
              aria-label="Cerrar menú"
              className="rounded-xl border border-white/10 bg-white/5 p-2 text-muted transition-colors hover:bg-white/10 hover:text-bone"
            >
              <X size={16} />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {secondary.map((item) => {
              const Icon = ICONS[item.icon] ?? LayoutDashboard;
              const active = isActive(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMoreOpen(false)}
                  className={`flex items-center gap-2.5 rounded-2xl border px-3 py-3 text-xs font-medium transition-all active:scale-[0.98] ${
                    active
                      ? 'border-[#a3b545]/45 bg-[#a3b545]/12 text-[#cfe08a] shadow-[0_0_16px_rgba(163,181,69,0.16)]'
                      : 'border-white/8 bg-white/[0.03] text-muted hover:border-white/15 hover:bg-white/[0.06] hover:text-bone'
                  }`}
                >
                  <Icon size={16} strokeWidth={1.8} />
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            })}
          </div>

          <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-3">
            <ThemeToggle />
            <LogoutButton />
          </div>
        </div>
      </div>

      {/* Barra de navegación inferior fija */}
      <nav
        aria-label="Navegación móvil"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-[#a3b545]/18 bg-[#070b14]/92 px-2 pb-[env(safe-area-inset-bottom)] pt-1.5 shadow-[0_-8px_32px_rgba(0,0,0,0.45)] backdrop-blur-2xl lg:hidden"
      >
        <div className="mx-auto grid max-w-md grid-cols-5 items-center">
          {primary.map((item) => {
            const Icon = ICONS[item.icon] ?? LayoutDashboard;
            const active = isActive(item.href);
            const isAI = item.href === '/admin/asistente';
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`relative flex flex-col items-center justify-center gap-1 rounded-2xl py-2 text-[10px] font-medium transition-all active:scale-95 ${
                  active
                    ? isAI
                      ? 'text-[#dce99d]'
                      : 'text-bone'
                    : 'text-muted hover:text-bone'
                }`}
              >
                {active && (
                  <span
                    className={`absolute top-0 h-0.5 w-8 rounded-full ${
                      isAI
                        ? 'bg-[#cfe08a] shadow-[0_0_12px_rgba(163,181,69,0.85)]'
                        : 'bg-[#a3b545] shadow-[0_0_10px_rgba(163,181,69,0.55)]'
                    }`}
                    aria-hidden
                  />
                )}
                <span
                  className={`flex h-7 w-7 items-center justify-center rounded-xl transition-all ${
                    active
                      ? isAI
                        ? 'bg-[#a3b545]/20 shadow-[0_0_18px_rgba(163,181,69,0.35)]'
                        : 'bg-white/10'
                      : ''
                  }`}
                >
                  <Icon size={18} strokeWidth={active ? 2.2 : 1.7} />
                </span>
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}

          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            className={`relative flex flex-col items-center justify-center gap-1 rounded-2xl py-2 text-[10px] font-medium transition-all active:scale-95 ${
              moreActive || moreOpen ? 'text-[#cfe08a]' : 'text-muted hover:text-bone'
            }`}
          >
            {(moreActive || moreOpen) && (
              <span
                className="absolute top-0 h-0.5 w-8 rounded-full bg-[#a3b545] shadow-[0_0_10px_rgba(163,181,69,0.55)]"
                aria-hidden
              />
            )}
            <span
              className={`flex h-7 w-7 items-center justify-center rounded-xl transition-all ${
                moreActive || moreOpen ? 'bg-[#a3b545]/15' : ''
              }`}
            >
              <MoreHorizontal size={18} strokeWidth={1.8} />
            </span>
            <span>Más</span>
          </button>
        </div>
      </nav>
    </>
  );
}
