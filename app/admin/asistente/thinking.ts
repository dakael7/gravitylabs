// Frases del indicador "pensando" de Entrophy.
// Diseño: pools contextuales por tema + pool general, barajado
// Fisher-Yates y cola de exclusión (los últimos textos mostrados) para
// que nunca se repita de forma consecutiva ni arranque siempre igual.

// Pool general sobrio, coherente con el tono de Gravity Labs.
const GENERAL = [
  'Procesando tu solicitud…',
  'Revisando los registros…',
  'Consultando el panel…',
  'Ordenando la información…',
  'Preparando la respuesta…',
  'Revisando el contexto…',
  'Un momento…',
  'Casi listo…',
];

// Pools contextuales: se activan cuando el último mensaje del usuario
// contiene palabras clave del dominio (licencias, cobranza, catálogo…).
const CONTEXTS: { match: RegExp; stage: string; pool: string[] }[] = [
  {
    match: /licencia|venc|renov|suspend|revoc/i,
    stage: 'Consultando licencias…',
    pool: [
      'Revisando licencias…',
      'Calculando vencimientos…',
      'Contrastando renovaciones…',
      'Revisando la cartera de licencias…',
      'Verificando estados de licencia…',
    ],
  },
  {
    match: /cobranza|cobro|cartera|factur|pago|deuda|monto/i,
    stage: 'Revisando cobranza…',
    pool: [
      'Revisando la cobranza…',
      'Contrastando pagos pendientes…',
      'Calculando la cartera…',
      'Verificando facturación…',
      'Revisando montos por cliente…',
    ],
  },
  {
    match: /cotiza|cotización|cotizacion|precio|presupuesto|descuento/i,
    stage: 'Consultando cotizaciones…',
    pool: [
      'Revisando cotizaciones…',
      'Calculando precios…',
      'Contrastando el catálogo…',
      'Verificando el embudo…',
      'Preparando el presupuesto…',
    ],
  },
  {
    match: /descarga|catálogo|catalogo|\bapp\b|release|velvet|instalador|build/i,
    stage: 'Consultando el catálogo…',
    pool: [
      'Consultando el catálogo…',
      'Revisando releases…',
      'Verificando descargas…',
      'Contrastando versiones…',
      'Revisando el catálogo público…',
    ],
  },
  {
    match: /log|error|debug|salud|sistema|ca[ií]d|falla|ca[ií]do|incidencia/i,
    stage: 'Revisando diagnóstico…',
    pool: [
      'Revisando los logs…',
      'Ejecutando diagnóstico…',
      'Verificando la salud del sistema…',
      'Analizando errores recientes…',
      'Contrastando métricas…',
    ],
  },
  {
    match: /reporte|informe|resumen|dashboard|kpi|m[eé]trica/i,
    stage: 'Preparando el reporte…',
    pool: [
      'Preparando el reporte…',
      'Consolidando métricas…',
      'Revisando indicadores…',
      'Organizando los datos…',
      'Generando el resumen…',
    ],
  },
  {
    match: /operador|equipo|usuario|permiso|rol|cuenta/i,
    stage: 'Revisando operadores…',
    pool: [
      'Revisando operadores…',
      'Verificando permisos…',
      'Consultando cuentas…',
      'Revisando roles…',
      'Contrastando accesos…',
    ],
  },
];

// Frases extra según el tono configurado en preferencias: matices
// sutiles sin sacrificar variedad.
const TONE_EXTRAS: Record<string, string[]> = {
  cercano: ['Dame un segundo…', 'Ya casi está…'],
  casual: ['Un momento…', 'Dame un segundo…'],
  formal: [],
  profesional: [],
};
// En tono formal las frases más coloquiales se filtran del pool.
const FORMAL_SKIP = new Set(['Un momento…', 'Casi listo…', 'Dame un segundo…']);

function shuffled<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Primera frase "de etapa": imita la fase real de consulta según el
// contexto detectado (p. ej. "Consultando licencias…"). Devuelve null
// si no hay contexto reconocible.
export function thinkingStage(userText: string): string | null {
  const ctx = CONTEXTS.find((c) => c.match.test(userText));
  return ctx ? ctx.stage : null;
}

// Siguiente frase del pool: mezcla pool general + contextual del tema
// + extras del tono, barajado Fisher-Yates y exclusión de las últimas
// `recent` mostradas para evitar repeticiones consecutivas.
export function nextThinkingPhrase(
  userText: string,
  recent: readonly string[],
  tone?: string,
): string {
  const ctx = CONTEXTS.find((c) => c.match.test(userText));
  let pool = [...GENERAL, ...(ctx?.pool ?? []), ...(TONE_EXTRAS[tone ?? ''] ?? [])];
  if (tone === 'formal') pool = pool.filter((p) => !FORMAL_SKIP.has(p));

  // Baraja y toma la primera que no esté en la cola de exclusión;
  // si todas fueron recientes, cae a una al azar del pool barajado.
  const order = shuffled(pool);
  const pick = order.find((p) => !recent.includes(p)) ?? order[0] ?? 'Procesando…';
  return pick;
}
