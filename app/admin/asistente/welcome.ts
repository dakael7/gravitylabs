// Bienvenida del chat de Entrophy: saludo/subtítulo personalizados
// (nombre + rol + franja horaria) y banco de sugerencias contextuales
// por sección del panel. Funciones puras — el componente solo las
// invoca y persiste la última selección en sessionStorage.

export interface WelcomeText {
  title: string;
  subtitle: string;
}

export type DayPart = 'mañana' | 'tarde' | 'noche';

export function dayPartOf(hour: number): DayPart {
  if (hour < 12) return 'mañana';
  if (hour < 19) return 'tarde';
  return 'noche';
}

// Combinaciones sobrias título + subtítulo. Placeholders:
// {name} primer nombre del operador, {saludo} saludo por franja
// horaria, {part} "esta mañana/tarde/noche", {role} rol legible.
const COMBOS: { t: string; s: string }[] = [
  { t: '¿Qué revisamos hoy, {name}?', s: 'Tu copiloto operativo en Gravity Labs.' },
  { t: 'Listo para operar en Gravity Labs.', s: 'Panel, licencias, cobranza y descargas en un solo hilo.' },
  { t: 'Entrophy en línea · ¿Por dónde empezamos?', s: 'Pregúntame por el panel o pídeme un reporte.' },
  { t: '{saludo}, {name}.', s: 'Gravity Labs a tu lado — licencias, ventas y sistema.' },
  { t: '¿En qué te ayudo, {name}?', s: 'Puedo consultar el panel, el catálogo y los reportes.' },
  { t: 'Operación del día, {part}.', s: 'Licencias, cobranza, descargas y diagnóstico a un mensaje.' },
  { t: 'Seguimos, {name}.', s: 'Tu copiloto en Gravity Labs está atento.' },
  { t: 'Panel Gravity Labs en línea.', s: '{saludo}, {name} — ¿revisamos métricas o catálogo?' },
  { t: '{saludo}, {name}.', s: 'Soy Entrophy, tu copiloto operativo en Gravity Labs.' },
  { t: '¿Qué necesita Gravity Labs {part}?', s: 'Licencias, ventas, descargas o diagnóstico — tú mandas.' },
];

const SALUDO: Record<DayPart, string> = {
  mañana: 'Buenos días',
  tarde: 'Buenas tardes',
  noche: 'Buenas noches',
};

const PART_PHRASE: Record<DayPart, string> = {
  mañana: 'esta mañana',
  tarde: 'esta tarde',
  noche: 'esta noche',
};

function fill(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
}

// Elige un combo aleatorio distinto al último usado (índice en
// sessionStorage) para que dos aperturas seguidas no repitan saludo.
export function pickWelcome(
  name: string,
  roleLabel: string,
  dayPart: DayPart,
  lastIdx: number,
): { text: WelcomeText; index: number } {
  let idx = Math.floor(Math.random() * COMBOS.length);
  if (COMBOS.length > 1 && idx === lastIdx) {
    idx = (idx + 1 + Math.floor(Math.random() * (COMBOS.length - 1))) % COMBOS.length;
  }
  const vars = {
    name: name || 'equipo',
    saludo: SALUDO[dayPart],
    part: PART_PHRASE[dayPart],
    role: roleLabel ? roleLabel.toLowerCase() : 'operador',
  };
  const c = COMBOS[idx];
  return {
    index: idx,
    text: { title: fill(c.t, vars), subtitle: fill(c.s, vars) },
  };
}

// ---------- Banco de sugerencias por categoría ----------

export type SuggestionCat = 'general' | 'licencias' | 'catalogo' | 'diagnostico' | 'reportes';

export const SUGGESTION_BANK: Record<SuggestionCat, string[]> = {
  general: [
    '¿Cómo va el panel hoy?',
    'Dame un resumen ejecutivo',
    '¿Qué recuerdas de mí?',
    '¿Qué puedes hacer por mí?',
  ],
  licencias: [
    '¿Qué licencias vencen pronto?',
    'Clientes de riesgo',
    'Cartera vencida',
    'Cotizaciones estancadas',
  ],
  catalogo: [
    '¿Qué builds están pendientes?',
    'Muéstrame las apps publicadas',
    'Rutas de descargables',
    'Comparar versiones disponibles',
  ],
  diagnostico: [
    'Revisa los errores recientes',
    'Actividad de operadores',
    'Salud del sistema',
    'Logs de hoy',
  ],
  reportes: [
    'Genera el reporte de finanzas',
    'Reporte de licencias por vencer',
    'Exporta la cobranza',
    'Top clientes del mes',
  ],
};

// Sección del admin → categoría de sugerencias prioritarias.
export function sectionCategory(pathname: string): SuggestionCat | null {
  if (pathname.startsWith('/admin/licencias') || pathname.startsWith('/admin/cobranza') ||
      pathname.startsWith('/admin/clientes') || pathname.startsWith('/admin/cotizaciones')) {
    return 'licencias';
  }
  if (pathname.startsWith('/admin/productos') || pathname.startsWith('/admin/descargas')) {
    return 'catalogo';
  }
  if (pathname.startsWith('/admin/debug')) return 'diagnostico';
  if (pathname.startsWith('/admin/reportes')) return 'reportes';
  return null;
}

function shuffled<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Elige `n` prompts de una categoría evitando los de `exclude`.
function take(cat: SuggestionCat, n: number, exclude: Set<string>): string[] {
  const pool = shuffled(SUGGESTION_BANK[cat]).filter((p) => !exclude.has(p));
  return pool.slice(0, n);
}

// 4 sugerencias: si hay categoría de sección, 2 suyas + 2 generales;
// si no, una de cada categoría disponible (Fisher-Yates de categorías).
// `exclude` contiene los prompts de la selección anterior (sesión).
export function pickSuggestions(sectionCat: SuggestionCat | null, exclude: Set<string>): string[] {
  if (sectionCat) {
    const out = [...take(sectionCat, 2, exclude), ...take('general', 2, exclude)];
    if (out.length >= 4) return out.slice(0, 4);
  }
  // Sin sección: una por categoría, orden aleatorio, rellenando si falta.
  const cats = shuffled(
    (Object.keys(SUGGESTION_BANK) as SuggestionCat[]).filter((c) => c !== 'general' || true),
  );
  const out: string[] = [];
  const used = new Set(exclude);
  for (const cat of cats) {
    if (out.length >= 4) break;
    const pick = take(cat, 1, used);
    if (pick.length) {
      out.push(pick[0]);
      used.add(pick[0]);
    }
  }
  // Relleno final desde el banco completo si alguna categoría se agotó.
  if (out.length < 4) {
    const rest = shuffled(
      (Object.keys(SUGGESTION_BANK) as SuggestionCat[]).flatMap((c) => SUGGESTION_BANK[c]),
    ).filter((p) => !used.has(p) && !out.includes(p));
    out.push(...rest.slice(0, 4 - out.length));
  }
  return out.slice(0, 4);
}
