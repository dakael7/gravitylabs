"use client";

import Image from "next/image";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { Check, Download, Search, Truck, X } from "lucide-react";
import { siteConfig } from "../lib/config";
import ScrollReveal from "./ScrollReveal";
import {
  entryPlatforms,
  platforms,
  type PlatformId,
} from "./DownloadsIcons";

// ============================================================
// TIPOS — catálogo agnóstico de suite / plataforma / app
// ============================================================

type AppStatus = "available" | "beta" | "coming" | "lts";

export interface ReleaseVariant {
  id: string;
  label: string;
  format: string;
  href: string;
  external?: boolean;
  buttonLabel: string;
  version: string;
  size: string;
  date: string;
  channel: string;
  checksum?: string;
  notes?: string;
  requirements?: string;
  network?: string;
  hardware?: string;
  signed?: boolean;
}

export interface CatalogApp {
  id: string;
  name: string;
  tagline: string;
  status: AppStatus;
  category: string;
  icon?: string;
  logo?: string;
  /** Array vacío = "Próximamente" en esa plataforma; undefined = no aplica */
  releases: Partial<Record<PlatformId, ReleaseVariant[]>>;
}

export interface SuiteDef {
  id: string;
  name: string;
  tagline: string;
  apps: CatalogApp[];
}

// ============================================================
// CATÁLOGO
// ============================================================

export const DEFAULT_SUITES: SuiteDef[] = [
  {
    id: "velvet",
    name: "VELVET",
    tagline: "Suite de herramientas para tu negocio.",
    apps: [
      {
        id: "velvet-prices",
        name: "VELVET Prices",
        tagline: "El consultor de precios que nunca se detiene.",
        status: "available",
        category: "Precios",
        icon: "/brand/prices.png",
        logo: "/brand/Prices-color.png",
        releases: {
          android: [
            {
              id: "velvet-prices-apk",
              label: "APK",
              format: "APK",
              href: "/downloads/velvet-prices-1.0.0.apk",
              buttonLabel: "Descargar APK",
              version: "1.0.0",
              size: "—",
              date: "—",
              channel: "Descarga directa",
              hardware: "PDA/Escáner",
              network: "LAN/Offline",
            },
          ],
        },
      },
      {
        id: "fleet-control",
        name: "Fleet Control",
        tagline: "Controla todos tus dispositivos del ecosistema.",
        status: "available",
        category: "Gestión",
        releases: {
          windows: [
            {
              id: "fleet-control-exe",
              label: "EXE",
              format: "EXE · x64",
              href: "/downloads/fleet-control-setup.exe",
              buttonLabel: "Descargar para Windows",
              version: "1.0.0",
              size: "—",
              date: "—",
              channel: "Descarga directa",
              signed: true,
            },
          ],
        },
      },
    ],
  },
];

// ============================================================
// METADATA
// ============================================================

const statusDot: Record<AppStatus, string> = {
  available: "var(--color-emerald-accent)",
  beta: "#f59e0b",
  coming: "var(--color-muted)",
  lts: "var(--color-indigo-bright)",
};

const statusLabel: Record<AppStatus, string> = {
  available: "Disponible",
  beta: "Beta",
  coming: "Próximamente",
  lts: "LTS",
};

const installGuides: Record<PlatformId, string> = {
  windows:
    "1. Descarga el instalador (.exe o .msi).\n2. Ejecútalo y sigue el asistente.\n3. Abre la app desde el menú Inicio.",
  android:
    "1. Descarga el archivo APK.\n2. Ábrelo en tu dispositivo; si el sistema lo pide, permite instalar apps de orígenes desconocidos.\n3. Sigue los pasos de instalación.",
  macos:
    "1. Descarga el paquete para tu chip (Apple Silicon o Intel).\n2. Abre el archivo y arrastra la app a Aplicaciones.\n3. La primera vez, autorízala en Ajustes → Privacidad y seguridad.",
  linux:
    "1. Descarga el paquete (AppImage o DEB/RPM).\n2. AppImage: dale permisos de ejecución (chmod +x) y ejecútalo. DEB/RPM: instálalo con tu gestor de paquetes.",
  ios: "1. Instala desde TestFlight o App Store.\n2. Abre la app y acepta los permisos solicitados.",
  web: "1. No requiere instalación.\n2. Abre el enlace y accede desde el navegador. Puedes añadirla a tu pantalla de inicio.",
};

const detailLinks: { label: string; href: string; external?: boolean }[] = [
  { label: "Requisitos del sistema", href: "#" },
  { label: "Historial de versiones", href: "#" },
  { label: "Verificación de integridad", href: "#" },
  {
    label: "Soporte",
    href: `https://wa.me/${siteConfig.whatsappNumber}?text=${encodeURIComponent(
      "Hola, necesito ayuda con una descarga de Gravity Labs."
    )}`,
    external: true,
  },
];

// ============================================================
// HELPERS
// ============================================================

interface PlatformApp {
  suite: SuiteDef;
  app: CatalogApp;
  variants: ReleaseVariant[];
}

function collectApps(platform: PlatformId, catalog: SuiteDef[]): PlatformApp[] {
  const out: PlatformApp[] = [];
  for (const suite of catalog) {
    for (const app of suite.apps) {
      if (app.releases[platform] !== undefined) {
        out.push({ suite, app, variants: app.releases[platform]! });
      }
    }
  }
  return out;
}

/** Meta mínima: versión + formato. Oculta cualquier campo vacío o "—". */
function metaText(v: ReleaseVariant): string {
  const parts = [
    v.version && v.version !== "—" ? `v${v.version}` : null,
    v.format && v.format !== "—" ? v.format : null,
  ].filter(Boolean);
  return parts.join(" · ");
}

// ============================================================
// ANALÍTICA DE DESCARGAS (pública)
// ============================================================

let statsCache: Promise<Record<string, number> | null> | null = null;

function fetchDownloadStats(): Promise<Record<string, number> | null> {
  if (!statsCache) {
    statsCache = fetch("/api/descargas/stats")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => (d?.byApp && typeof d.byApp === "object" ? (d.byApp as Record<string, number>) : null))
      .catch(() => null);
  }
  return statsCache;
}

function trackDownload(appSlug: string, releaseKey: string, platform: string) {
  try {
    const body = JSON.stringify({ app: appSlug, release: releaseKey, platform });
    if (navigator.sendBeacon) {
      navigator.sendBeacon("/api/descargas/track", new Blob([body], { type: "application/json" }));
    } else {
      void fetch("/api/descargas/track", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
        keepalive: true,
      }).catch(() => {});
    }
  } catch {
    // El tracking nunca interrumpe la descarga.
  }
}

function DownloadCount({ slug }: { slug: string }) {
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    void fetchDownloadStats().then((byApp) => {
      if (!alive || !byApp) return;
      const n = byApp[slug];
      if (n) setCount(n);
    });
    return () => {
      alive = false;
    };
  }, [slug]);
  if (!count) return null;
  return (
    <span
      className="ml-1.5 inline-flex items-center gap-1 rounded-full border border-white/10 px-1.5 py-0.5 text-[10px] text-[var(--color-muted)]"
      title={`${count} descarga(s) registrada(s)`}
    >
      <Download size={9} aria-hidden="true" />
      {count}
    </span>
  );
}

// ============================================================
// BOTÓN DE DESCARGA CON MICRO-INTERACCIÓN
// ============================================================

function DownloadButton({
  variant,
  appName,
  appSlug,
  platform,
  onDone,
}: {
  variant: ReleaseVariant;
  appName: string;
  appSlug: string;
  platform: string;
  onDone: () => void;
}) {
  const [phase, setPhase] = useState<"idle" | "busy" | "done">("idle");
  const [progress, setProgress] = useState(0);
  const onDoneRef = useRef(onDone);

  useEffect(() => {
    onDoneRef.current = onDone;
  });

  useEffect(() => {
    if (phase !== "busy") return;
    const tick = setInterval(
      () => setProgress((p) => Math.min(96, p + Math.random() * 16 + 7)),
      110
    );
    const finish = setTimeout(() => {
      setProgress(100);
      setPhase("done");
      onDoneRef.current();
    }, 1500);
    return () => {
      clearInterval(tick);
      clearTimeout(finish);
    };
  }, [phase]);

  return (
    <a
      href={variant.href}
      {...(variant.external
        ? { target: "_blank", rel: "noopener noreferrer" }
        : { download: true })}
      onClick={(e) => {
        if (phase !== "idle") {
          e.preventDefault();
          return;
        }
        trackDownload(appSlug, variant.id, platform);
        setPhase("busy");
        setProgress(8);
      }}
      aria-label={`${variant.buttonLabel} — ${appName}`}
      className={`btn dl-shimmer dl-cta relative overflow-hidden !px-3.5 !py-1.5 !min-h-0 !text-xs transition-colors ${
        phase === "done" ? "btn-secondary" : "btn-primary"
      }`}
    >
      {phase === "busy" && (
        <span
          className="absolute bottom-0 left-0 h-[2px] bg-[var(--color-indigo-bright)] transition-[width] duration-150 ease-out"
          style={{ width: `${progress}%` }}
          aria-hidden="true"
        />
      )}
      <span className="relative flex items-center gap-1.5">
        {phase === "idle" && (
          <>
            <Download size={13} aria-hidden="true" />
            {variant.buttonLabel}
          </>
        )}
        {phase === "busy" && <>Descargando…</>}
        {phase === "done" && (
          <>
            <Check size={13} aria-hidden="true" />
            Descargado
          </>
        )}
      </span>
    </a>
  );
}

// ============================================================
// FILA DE APLICACIÓN (minimal)
// ============================================================

function AppRow({
  item,
  platform,
  selectedVariant,
  onSelectVariant,
  onInspect,
  last,
  hero,
}: {
  item: PlatformApp;
  platform: string;
  selectedVariant: ReleaseVariant | null;
  onSelectVariant: (variantId: string) => void;
  onInspect: (app: CatalogApp) => void;
  last: boolean;
  hero: boolean;
}) {
  const { app, suite, variants } = item;
  const [downloaded, setDownloaded] = useState(false);
  const v = selectedVariant ?? variants[0] ?? null;
  const comingSoon = variants.length === 0;
  const status = comingSoon ? "coming" : app.status;
  const showStatus = status !== "available";
  const meta = v ? metaText(v) : "";

  return (
    <div
      className={`dl-row flex items-center gap-4 ${hero ? "py-6" : "py-4"} ${
        last ? "" : "border-b border-white/[0.06]"
      }`}
    >
      {/* Icono */}
      {app.icon ? (
        <Image
          src={app.icon}
          alt=""
          aria-hidden="true"
          width={48}
          height={48}
          sizes="48px"
          className="dl-icon w-12 h-12 rounded-xl object-contain flex-shrink-0"
        />
      ) : (
        <span className="dl-icon w-12 h-12 flex items-center justify-center flex-shrink-0">
          <Truck size={24} color="var(--color-indigo-bright)" aria-hidden="true" />
        </span>
      )}

      {/* Nombre + origen + descripción + meta mínima */}
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2 min-w-0">
          {app.logo ? (
            <Image
              src={app.logo}
              alt={app.name}
              width={240}
              height={64}
              sizes="160px"
              className="h-5 w-auto object-contain object-left flex-shrink-0"
            />
          ) : (
            <span className="font-display font-semibold text-[15px] text-[var(--color-bone)] truncate">
              {app.name}
              <DownloadCount slug={app.id} />
            </span>
          )}
          <span className="text-[11px] text-[var(--color-muted)]/60 truncate flex-shrink-0">
            {suite.name}
          </span>
        </div>
        <p className="text-xs text-[var(--color-muted)] truncate mt-0.5">
          {app.tagline}
        </p>
        {meta && (
          <p className="text-[11px] font-mono text-[var(--color-muted)]/70 truncate mt-0.5">
            {meta}
          </p>
        )}

        {/* Variantes inline (solo si hay más de una) */}
        {variants.length > 1 && (
          <div className="flex gap-3 mt-1.5">
            {variants.map((variant) => {
              const active = v?.id === variant.id;
              return (
                <button
                  key={variant.id}
                  type="button"
                  onClick={() => onSelectVariant(variant.id)}
                  aria-pressed={active}
                  className={`text-[11px] font-medium pb-0.5 border-b transition-colors ${
                    active
                      ? "text-[var(--color-bone)] border-[var(--color-indigo-bright)]"
                      : "text-[var(--color-muted)] border-transparent hover:text-[var(--color-bone)]"
                  }`}
                >
                  {variant.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Estado + acciones */}
      <div className="flex items-center gap-3 flex-shrink-0">
        {showStatus && (
          <span className="flex items-center gap-1.5 text-[11px] text-[var(--color-muted)]">
            <span
              className="w-1.5 h-1.5 rounded-full"
              style={{ background: statusDot[status] }}
            />
            {statusLabel[status]}
          </span>
        )}
        {comingSoon || !v ? (
          <span className="text-[11px] text-[var(--color-muted)]">
            Próximamente
          </span>
        ) : (
          <>
            <button
              type="button"
              onClick={() => onInspect(app)}
              className="text-[11px] text-[var(--color-cyan-accent)] hover:underline"
            >
              {downloaded ? "Ver notas y hash" : "Detalles"}
            </button>
            <DownloadButton
              variant={v}
              appName={app.name}
              appSlug={app.id}
              platform={platform}
              onDone={() => setDownloaded(true)}
            />
          </>
        )}
      </div>
    </div>
  );
}

// ============================================================
// DRAWER DE DETALLES
// ============================================================

function InspectorDrawer({
  app,
  platform,
  variant,
  onClose,
}: {
  app: CatalogApp;
  platform: PlatformId;
  variant: ReleaseVariant | null;
  onClose: () => void;
}) {
  const platformLabel =
    platforms.find((p) => p.id === platform)?.label ?? platform;
  return (
    <div
      className="border-t border-white/[0.06] p-5"
      style={{ background: "rgba(10,14,24,0.6)" }}
      role="dialog"
      aria-label={`Detalles de ${app.name}`}
    >
      <div className="flex items-start justify-between gap-4 mb-4">
        <div>
          <h4 className="font-display font-bold text-base text-[var(--color-bone)]">
            {app.name}
            <DownloadCount slug={app.id} />
          </h4>
          <p className="text-xs text-[var(--color-muted)]">
            {platformLabel}
            {variant ? ` · ${variant.label} · v${variant.version}` : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar detalles"
          className="w-9 h-9 flex items-center justify-center rounded-lg text-[var(--color-muted)] hover:text-[var(--color-bone)] hover:bg-white/10 transition-colors"
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>

      {variant && (
        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
          {[
            ["Versión", variant.version && variant.version !== "—" ? `v${variant.version}` : ""],
            ["Tamaño", variant.size],
            ["Fecha", variant.date],
            ["Canal", variant.channel],
          ]
            .filter(([, val]) => val && val !== "—")
            .map(([k, val]) => (
            <div key={k}>
              <dt className="text-[10px] uppercase tracking-wider text-[var(--color-muted)]">
                {k}
              </dt>
              <dd className="text-sm text-[var(--color-bone)] font-mono">{val}</dd>
            </div>
          ))}
        </dl>
      )}

      <div className="flex flex-col gap-3 text-sm">
        {variant?.checksum && (
          <div>
            <p className="text-[11px] uppercase tracking-wider text-[var(--color-muted)] mb-1">
              SHA-256
            </p>
            <p className="font-mono text-[11px] text-[var(--color-bone)] break-all bg-white/5 rounded-lg p-2 border border-white/10">
              {variant.checksum}
            </p>
          </div>
        )}
        {variant?.notes && (
          <div>
            <p className="text-[11px] uppercase tracking-wider text-[var(--color-muted)] mb-1">
              Notas de la versión
            </p>
            <p className="text-[var(--color-muted)] text-[13px] leading-relaxed whitespace-pre-line">
              {variant.notes}
            </p>
          </div>
        )}
        {variant?.requirements && (
          <div>
            <p className="text-[11px] uppercase tracking-wider text-[var(--color-muted)] mb-1">
              Requisitos / dependencias
            </p>
            <p className="text-[var(--color-muted)] text-[13px] leading-relaxed whitespace-pre-line">
              {variant.requirements}
            </p>
          </div>
        )}
        {variant?.network && (
          <p className="text-[13px] text-[var(--color-muted)]">
            <span className="text-[var(--color-bone)]">Red:</span> {variant.network}
          </p>
        )}
        <div>
          <p className="text-[11px] uppercase tracking-wider text-[var(--color-muted)] mb-1">
            Instalación rápida — {platformLabel}
          </p>
          <p className="text-[var(--color-muted)] text-[13px] leading-relaxed whitespace-pre-line">
            {installGuides[platform]}
          </p>
        </div>

        {/* Enlaces de soporte e integridad */}
        <div className="flex flex-wrap gap-x-4 gap-y-1 pt-2 border-t border-white/[0.06]">
          {detailLinks.map((link) => (
            <a
              key={link.label}
              href={link.href}
              {...(link.external
                ? { target: "_blank", rel: "noopener noreferrer" }
                : {})}
              className="text-[11px] text-[var(--color-muted)] hover:text-[var(--color-bone)] transition-colors"
            >
              {link.label}
            </a>
          ))}
        </div>
      </div>
    </div>
  );
}

// ============================================================
// MODAL DE DESCARGAS
// ============================================================

function DownloadsModal({
  initialPlatform,
  closing,
  catalog,
  onClose,
}: {
  initialPlatform: PlatformId;
  closing: boolean;
  catalog: SuiteDef[];
  onClose: () => void;
}) {
  const [tab, setTab] = useState<PlatformId>(initialPlatform);
  const [dir, setDir] = useState<1 | -1>(1);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string>("all");
  const [variantSel, setVariantSel] = useState<Record<string, string>>({});
  const [inspector, setInspector] = useState<{
    app: CatalogApp;
    platform: PlatformId;
  } | null>(null);
  const [drawerClosing, setDrawerClosing] = useState(false);

  const cardRef = useRef<HTMLDivElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const prevSize = useRef<{ w: number; h: number } | null>(null);
  const [indicator, setIndicator] = useState({ x: 0, w: 0 });

  const platformLabel =
    platforms.find((p) => p.id === tab)?.label ?? tab;

  // FLIP: anima cambios de tamaño del contenedor (lista, pestañas, filtros).
  // El drawer NO entra aquí: su propia animación de grid-template-rows ya
  // interpola la altura de forma fluida, y un height inline fijado dejaría
  // espacio vacío al cerrarse.
  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const clearInline = () => {
      el.style.transition = "";
      el.style.width = "";
      el.style.height = "";
      el.style.willChange = "";
    };
    const r = el.getBoundingClientRect();
    const prev = prevSize.current;
    prevSize.current = { w: r.width, h: r.height };
    if (!prev) return;
    const dw = Math.abs(r.width - prev.w);
    const dh = Math.abs(r.height - prev.h);
    if (dw < 1 && dh < 1) {
      clearInline();
      return;
    }

    el.style.width = `${prev.w}px`;
    el.style.height = `${prev.h}px`;
    el.style.willChange = "width, height, transform";
    void el.offsetHeight;
    el.style.transition =
      "width 240ms var(--ease-out-apple), height 240ms var(--ease-out-apple)";
    requestAnimationFrame(() => {
      el.style.width = `${r.width}px`;
      el.style.height = `${r.height}px`;
    });
    const done = () => clearInline();
    el.addEventListener("transitionend", done, { once: true });
    window.setTimeout(done, 300);
  }, [tab, query, category]);

  // Indicador deslizante de la pestaña activa
  useLayoutEffect(() => {
    const btn = tabsRef.current?.querySelector<HTMLElement>(
      `[data-platform="${tab}"]`
    );
    if (btn) setIndicator({ x: btn.offsetLeft, w: btn.offsetWidth });
  }, [tab]);

  useEffect(() => {
    const onResize = () => {
      const btn = tabsRef.current?.querySelector<HTMLElement>(
        `[data-platform="${tab}"]`
      );
      if (btn) setIndicator({ x: btn.offsetLeft, w: btn.offsetWidth });
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [tab]);

  const items = useMemo(() => collectApps(tab, catalog), [tab, catalog]);

  const categories = useMemo(
    () => Array.from(new Set(items.map((i) => i.app.category))),
    [items]
  );

  const showFilters = items.length > 3;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter(({ app }) => {
      if (category !== "all" && app.category !== category) return false;
      if (!q) return true;
      return (
        app.name.toLowerCase().includes(q) ||
        app.tagline.toLowerCase().includes(q)
      );
    });
  }, [items, query, category]);

  const closeInspector = () => {
    setDrawerClosing(true);
    window.setTimeout(() => {
      setInspector(null);
      setDrawerClosing(false);
    }, 220);
  };

  const selectTab = (id: PlatformId) => {
    const order = platforms.map((p) => p.id);
    const next = order.indexOf(id);
    const prev = order.indexOf(tab);
    setDir(next >= prev ? 1 : -1);
    setTab(id);
    setQuery("");
    setCategory("all");
    setInspector(null);
    setDrawerClosing(false);
  };

  const selectedVariantFor = (app: CatalogApp): ReleaseVariant | null => {
    const variants = app.releases[tab] ?? [];
    const sel = variantSel[`${app.id}:${tab}`];
    return variants.find((v) => v.id === sel) ?? variants[0] ?? null;
  };

  const inspectorVariant = inspector
    ? ((inspector.app.releases[inspector.platform] ?? []).find(
        (v) => v.id === variantSel[`${inspector.app.id}:${inspector.platform}`]
      ) ??
      inspector.app.releases[inspector.platform]?.[0] ??
      null)
    : null;

  const supportHref = `https://wa.me/${siteConfig.whatsappNumber}?text=${encodeURIComponent(
    `Hola, me interesa descargar una aplicación para ${platformLabel}.`
  )}`;

  const isHero = filtered.length === 1;

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 ${
        closing ? "dl-backdrop-out" : "dl-backdrop"
      }`}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Descargas"
    >
      <div
        ref={cardRef}
        className={`glass-card relative w-full max-w-[780px] max-h-[85vh] flex flex-col overflow-hidden ${
          closing ? "dl-card-out" : "dl-card"
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabecera mínima */}
        <div className="flex items-center justify-between gap-4 px-7 pt-6 md:px-8">
          <h3 className="font-display font-bold text-2xl text-[var(--color-bone)]">
            Descargas
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="w-9 h-9 flex items-center justify-center rounded-lg text-[var(--color-muted)] hover:text-[var(--color-bone)] hover:bg-white/10 transition-colors flex-shrink-0"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        {/* Plataformas — fila limpia con indicador activo animado */}
        <div className="px-7 md:px-8 pt-4">
          <div
            ref={tabsRef}
            className="platform-tabs relative flex items-center gap-1 overflow-x-auto"
            role="tablist"
            aria-label="Plataforma"
          >
            {platforms.map((p) => {
              const active = tab === p.id;
              const hasApps = collectApps(p.id, catalog).length > 0;
              const Icon = p.icon;
              return (
                <button
                  key={p.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-platform={p.id}
                  onClick={() => selectTab(p.id)}
                  className={`dl-tab relative flex items-center gap-1.5 px-3 py-2 text-xs font-medium whitespace-nowrap ${
                    active
                      ? "text-[var(--color-bone)]"
                      : "text-[var(--color-muted)] hover:text-[var(--color-bone)]"
                  } ${hasApps ? "" : "opacity-40"}`}
                >
                  <Icon size={15} />
                  {p.label}
                </button>
              );
            })}
            <span
              className="absolute bottom-0 left-0 h-[2px] rounded-full bg-[var(--color-indigo-bright)] pointer-events-none transition-[transform,width] duration-300"
              style={{
                transform: `translateX(${indicator.x}px)`,
                width: indicator.w,
              }}
              aria-hidden="true"
            />
          </div>
        </div>

        {/* Búsqueda + filtro (solo si hay > 3 apps) */}
        {showFilters && (
          <div className="flex gap-2 px-7 md:px-8 pt-4">
            <div className="relative flex-1">
              <Search
                size={14}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-muted)]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar aplicación…"
                className="w-full bg-white/5 border border-white/10 rounded-lg pl-8 pr-3 py-2 text-sm text-[var(--color-bone)] placeholder:text-[var(--color-muted)] focus:outline-none focus:border-[rgba(91,94,244,0.6)]"
              />
            </div>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-[var(--color-bone)] focus:outline-none focus:border-[rgba(91,94,244,0.6)]"
              aria-label="Filtrar por categoría"
            >
              <option value="all">Todas</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Lista de apps */}
        <div className="flex-1 overflow-y-auto px-7 md:px-8 pt-2">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-14 text-center">
              <p className="text-sm text-[var(--color-muted)]">
                No hay aplicaciones para{" "}
                <strong className="text-[var(--color-bone)]">{platformLabel}</strong>{" "}
                por ahora.
              </p>
              <p className="text-sm text-[var(--color-muted)]">
                Cambia de pestaña para ver otras plataformas.
              </p>
              <a
                href={supportHref}
                target="_blank"
                rel="noopener noreferrer"
                className="text-sm text-[var(--color-cyan-accent)] hover:underline mt-1"
              >
                ¿La necesitas? Escríbenos por WhatsApp
              </a>
            </div>
          ) : (
            <div
              key={tab}
              className="dl-content-in"
              style={{ "--dx": `${dir * 8}px` } as CSSProperties}
            >
              <div className={isHero ? "max-w-[620px] mx-auto" : ""}>
                {filtered.map((item, i) => (
                  <AppRow
                    key={item.app.id}
                    item={item}
                    platform={tab}
                    hero={isHero}
                    selectedVariant={selectedVariantFor(item.app)}
                    onSelectVariant={(variantId) =>
                      setVariantSel((prev) => ({
                        ...prev,
                        [`${item.app.id}:${tab}`]: variantId,
                      }))
                    }
                    onInspect={(a) => {
                      setInspector({ app: a, platform: tab });
                      setDrawerClosing(false);
                    }}
                    last={i === filtered.length - 1}
                  />
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Panel de detalles — integrado en el flujo, empuja la lista */}
        <div
          className={`dl-drawer-slot ${
            inspector && !drawerClosing ? "is-open" : ""
          } ${drawerClosing ? "is-closing" : ""}`}
        >
          <div className="min-h-0 overflow-hidden">
            {inspector && (
              <InspectorDrawer
                app={inspector.app}
                platform={inspector.platform}
                variant={inspectorVariant}
                onClose={closeInspector}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// SECCIÓN "DESCARGAS" (landing)
// ============================================================

export default function Downloads({
  catalog,
}: {
  catalog?: SuiteDef[];
} = {}) {
  const suites = catalog ?? DEFAULT_SUITES;
  const [modalPlatform, setModalPlatform] = useState<PlatformId | null>(null);
  const [modalClosing, setModalClosing] = useState(false);

  const closeModal = () => {
    setModalClosing(true);
    window.setTimeout(() => {
      setModalPlatform(null);
      setModalClosing(false);
    }, 190);
  };

  useEffect(() => {
    if (!modalPlatform) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeModal();
    };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [modalPlatform]);

  return (
    <section
      id="descargas"
      className="py-16 md:py-24 bg-space bg-dots"
      aria-labelledby="descargas-title"
    >
      <div className="max-w-6xl mx-auto px-5">
        <ScrollReveal className="mb-12 max-w-2xl">
          <p
            className="overline mb-3"
            style={{ color: "var(--color-indigo-bright)" }}
          >
            Descargas
          </p>
          <h2
            id="descargas-title"
            className="font-display font-bold text-3xl md:text-4xl text-[var(--color-bone)] leading-tight mb-4"
          >
            Nuestras aplicaciones,{" "}
            <em className="not-italic text-[var(--color-indigo-bright)]">
              listas para usar.
            </em>
          </h2>
        </ScrollReveal>

        {/* Selector de plataforma (puntos de entrada al catálogo) */}
        <ScrollReveal className="mb-4">
          <div className="flex flex-col items-center gap-5">
            <p className="text-sm font-semibold uppercase tracking-widest text-[var(--color-muted)]">
              Selecciona tu plataforma
            </p>
            <div
              className="grid grid-cols-2 gap-5 w-full max-w-xl mx-auto"
              role="group"
              aria-label="Selecciona tu plataforma"
            >
              {entryPlatforms.map((p) => {
                const active = modalPlatform === p.id;
                const Icon = p.icon;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setModalPlatform(p.id)}
                    aria-pressed={active}
                    aria-haspopup="dialog"
                    className={[
                      "glass-card glass-card-hover platform-btn relative flex flex-col items-center justify-center gap-5 aspect-square rounded-3xl",
                      active
                        ? "border-[rgba(91,94,244,0.7)] shadow-[0_0_32px_rgba(91,94,244,0.4)]"
                        : "",
                    ].join(" ")}
                    style={
                      active
                        ? {
                            background:
                              "linear-gradient(135deg, rgba(91,94,244,0.18) 0%, rgba(17,24,39,0.85) 60%)",
                          }
                        : {}
                    }
                  >
                    <span className="platform-icon relative">
                      <Icon size={56} />
                    </span>
                    <span className="font-display font-bold text-2xl md:text-3xl text-[var(--color-bone)] relative">
                      {p.label}
                    </span>
                    {active && (
                      <span
                        className="absolute top-3 right-3 w-7 h-7 rounded-full flex items-center justify-center"
                        style={{ background: "var(--color-emerald-accent)" }}
                      >
                        <Check size={16} color="#052e1b" aria-hidden="true" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => setModalPlatform("windows")}
              className="text-sm text-[var(--color-muted)] hover:text-[var(--color-bone)] transition-colors"
            >
              ¿Otra plataforma? Explorar todas →
            </button>
          </div>
        </ScrollReveal>
      </div>

      {modalPlatform && (
        <DownloadsModal
          initialPlatform={modalPlatform}
          closing={modalClosing}
          catalog={suites}
          onClose={closeModal}
        />
      )}
    </section>
  );
}
