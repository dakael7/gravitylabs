// Cliente unificado de modelos para Entrophy.
//
// Soporta dos familias de providers:
//  - "gemini": SDK @google/genai directo (GEMINI_API_KEY)
//  - "openai": API compatible con OpenAI /chat/completions — cubre
//    OpenRouter, Groq, OpenAI, Mistral, DeepInfra, etc. Cada entrada del
//    registry define su baseURL y la env var de su key.
//
// El orquestador (pickModel) clasifica cada mensaje y elige el modelo
// más barato capaz; si el provider no tiene key configurada o falla,
// cae al siguiente de la cadena.

import { GoogleGenAI, type Content, type FunctionDeclaration } from '@google/genai';

// Tope de tokens de salida por llamada. Sin él, los providers que no lo
// envían (OpenRouter) asumen el máximo del modelo (~64k-128k) y la
// validación de créditos puede rechazar la petición con HTTP 402.
const MAX_OUTPUT_TOKENS = 4096;

// ---------------------------------------------------------------
// Mensajes neutros (independientes del provider)
// ---------------------------------------------------------------

export interface ToolCall {
  name: string;
  args: Record<string, unknown>;
}

export type NeutralMessage =
  | { role: 'user'; text: string }
  | { role: 'assistant'; text?: string; toolCalls?: ToolCall[] }
  | { role: 'tool'; calls: { name: string; response: Record<string, unknown> }[] };

export interface ToolSpec {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface ChatResult {
  text: string;
  toolCalls: ToolCall[];
}

// ---------------------------------------------------------------
// Registry de modelos
// ---------------------------------------------------------------

export interface ModelEntry {
  /** id interno estable, usable desde la API (`model` en el body) */
  id: string;
  label: string;
  provider: 'gemini' | 'openai';
  /** modelo upstream (para openai puede ser el id de OpenRouter) */
  upstream: string;
  /** 0 = trivial/barato, 1 = normal, 2 = análisis complejo */
  tier: 0 | 1 | 2;
  /** ~USD por 1M tokens (input+output aprox) para ordenar economía */
  cost: number;
  envKey?: string;
  baseURL?: string;
  extraHeaders?: Record<string, string>;
}

const MODELS: ModelEntry[] = [
  // --- Tier 0: trivial / saludos / clasificación barata ---
  { id: 'gemini-flash-lite', label: 'Gemini 3.5 Flash Lite', provider: 'gemini', upstream: process.env.GEMINI_MODEL ?? 'gemini-3.5-flash-lite', tier: 0, cost: 0.05 },
  { id: 'llama-3.3-70b', label: 'Llama 3.3 70B (Groq)', provider: 'openai', upstream: 'llama-3.3-70b-versatile', tier: 0, cost: 0.06, envKey: 'GROQ_API_KEY', baseURL: 'https://api.groq.com/openai/v1' },
  { id: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash Lite (OR)', provider: 'openai', upstream: 'google/gemini-2.5-flash-lite', tier: 0, cost: 0.08, envKey: 'OPENROUTER_API_KEY', baseURL: 'https://openrouter.ai/api/v1' },
  { id: 'deepseek-chat', label: 'DeepSeek Chat (OR)', provider: 'openai', upstream: 'deepseek/deepseek-chat', tier: 0, cost: 0.10, envKey: 'OPENROUTER_API_KEY', baseURL: 'https://openrouter.ai/api/v1' },

  // --- Tier 1: uso normal del panel ---
  { id: 'gpt-oss-120b', label: 'GPT-OSS 120B (Groq)', provider: 'openai', upstream: 'openai/gpt-oss-120b', tier: 1, cost: 0.15, envKey: 'GROQ_API_KEY', baseURL: 'https://api.groq.com/openai/v1' },
  { id: 'gpt-4o-mini', label: 'GPT-4o mini (OR)', provider: 'openai', upstream: 'openai/gpt-4o-mini', tier: 1, cost: 0.30, envKey: 'OPENROUTER_API_KEY', baseURL: 'https://openrouter.ai/api/v1' },
  { id: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash (OR)', provider: 'openai', upstream: 'google/gemini-3.5-flash', tier: 1, cost: 0.60, envKey: 'OPENROUTER_API_KEY', baseURL: 'https://openrouter.ai/api/v1' },

  // --- Tier 2: análisis complejo, decisiones, redacción larga ---
  { id: 'gemini-3.1-pro', label: 'Gemini 3.1 Pro (OR)', provider: 'openai', upstream: 'google/gemini-3.1-pro-preview', tier: 2, cost: 2.5, envKey: 'OPENROUTER_API_KEY', baseURL: 'https://openrouter.ai/api/v1' },
  { id: 'claude-sonnet', label: 'Claude Sonnet 4.5 (OR)', provider: 'openai', upstream: 'anthropic/claude-sonnet-4.5', tier: 2, cost: 3.0, envKey: 'OPENROUTER_API_KEY', baseURL: 'https://openrouter.ai/api/v1' },
];

function apiKeyFor(m: ModelEntry): string | null {
  if (m.provider === 'gemini') return process.env.GEMINI_API_KEY ?? null;
  return m.envKey ? (process.env[m.envKey] ?? null) : (process.env.OPENAI_API_KEY ?? null);
}

export function availableModels(): ModelEntry[] {
  return MODELS.filter((m) => !!apiKeyFor(m));
}

export function findModel(id: string): ModelEntry | null {
  return MODELS.find((m) => m.id === id) ?? null;
}

// ---------------------------------------------------------------
// Orquestador: clasifica el mensaje y elige el modelo más barato
// ---------------------------------------------------------------

const COMPLEX_RE =
  /(analiz|compar|estrategi|diagn[óo]stic|recomend|planific|resumen ejecutivo|por ?qu[ée]|c[óo]mo (mejorar|optimizar|reducir)|forecast|proyecci|trade-?off|decisi[óo]n|arquitectura|dise[ñn]a|redacta|propuesta|estrategia)/i;
const TRIVIAL_RE =
  /^(hola|buenas|buenos d[ií]as|buenas tardes|buenas noches|gracias|ok|okay|vale|listo|perfecto|s[ií]|no|claro|entiendo|de acuerdo|adi[oó]s|chao|hey)[\s!.?]*$/i;

function classify(text: string): 0 | 1 | 2 {
  const t = text.trim();
  if (t.length < 40 || TRIVIAL_RE.test(t)) return 0;
  if (t.length > 900 || COMPLEX_RE.test(t)) return 2;
  if (t.length > 300) return 1;
  return 1;
}

/**
 * Candidatos ordenados según el modo de ruteo:
 *  - 'fast': modelos tier 0 (más baratos/veloces) primero
 *  - 'max':  modelos tier 2 (más capaces) primero
 *  - default ('balanced'): clasifica el mensaje y equilibra costo/calidad
 */
export function pickModel(
  text: string,
  requested?: string | null,
  route?: 'fast' | 'max' | null,
): ModelEntry[] {
  const avail = availableModels();
  if (!avail.length) return [];
  if (requested) {
    const m = findModel(requested);
    if (m && apiKeyFor(m)) return [m];
    // fallback silencioso si el id pedido no está disponible
  }
  if (route === 'fast') {
    const cheap = avail.filter((m) => m.tier === 0).sort((a, b) => a.cost - b.cost);
    const rest = avail.filter((m) => m.tier > 0).sort((a, b) => a.cost - b.cost);
    return [...cheap, ...rest];
  }
  if (route === 'max') {
    return [...avail].sort((a, b) => b.tier - a.tier || b.cost - a.cost);
  }
  const tier = classify(text);
  const sameTier = avail.filter((m) => m.tier === tier).sort((a, b) => a.cost - b.cost);
  const upper = avail.filter((m) => m.tier > tier).sort((a, b) => a.cost - b.cost);
  return [...sameTier, ...upper];
}

// ---------------------------------------------------------------
// Conversión de schemas Gemini → JSON Schema (OpenAI)
// ---------------------------------------------------------------

function toJsonSchema(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(toJsonSchema);
  if (node && typeof node === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      if (k === 'type' && typeof v === 'string') {
        out[k] = v.toLowerCase();
      } else {
        out[k] = toJsonSchema(v);
      }
    }
    return out;
  }
  return node;
}

// ---------------------------------------------------------------
// Gemini
// ---------------------------------------------------------------

function toGeminiContents(messages: NeutralMessage[]): Content[] {
  const contents: Content[] = [];
  for (const m of messages) {
    if (m.role === 'user') {
      contents.push({ role: 'user', parts: [{ text: m.text }] });
    } else if (m.role === 'assistant') {
      const parts: object[] = [];
      if (m.text) parts.push({ text: m.text });
      for (const tc of m.toolCalls ?? []) {
        parts.push({ functionCall: { name: tc.name, args: tc.args } });
      }
      contents.push({ role: 'model', parts: parts as Content['parts'] });
    } else {
      contents.push({
        role: 'user',
        parts: m.calls.map((c) => ({
          functionResponse: { name: c.name, response: c.response },
        })) as Content['parts'],
      });
    }
  }
  return contents;
}

async function callGemini(
  model: ModelEntry,
  apiKey: string,
  opts: { system: string; messages: NeutralMessage[]; tools: ToolSpec[]; temperature: number },
): Promise<ChatResult> {
  const ai = new GoogleGenAI({ apiKey });
  const response = await ai.models.generateContent({
    model: model.upstream,
    contents: toGeminiContents(opts.messages),
    config: {
      systemInstruction: opts.system,
      tools: [
        {
          functionDeclarations: opts.tools.map(
            (t) =>
              ({
                name: t.name,
                description: t.description,
                parameters: t.parameters as FunctionDeclaration['parameters'],
              }) as FunctionDeclaration,
          ),
        },
      ],
      temperature: opts.temperature,
      maxOutputTokens: MAX_OUTPUT_TOKENS,
    },
  });

  const fnParts =
    (response as { functionCalls?: { name: string; args?: Record<string, unknown> }[] }).functionCalls ??
    (response.candidates?.[0]?.content?.parts ?? [])
      .filter((p) => 'functionCall' in p && p.functionCall)
      .map((p) => {
        const fc = (p as { functionCall: { name: string; args?: Record<string, unknown> } }).functionCall;
        return { name: fc.name, args: fc.args ?? {} };
      });

  return {
    text: response.text ?? '',
    toolCalls: fnParts.map((f) => ({ name: f.name, args: f.args ?? {} })),
  };
}

// ---------------------------------------------------------------
// OpenAI-compatible (OpenRouter / Groq / OpenAI / Mistral / etc.)
// ---------------------------------------------------------------

function toOpenAIMessages(
  system: string,
  messages: NeutralMessage[],
): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [{ role: 'system', content: system }];
  for (const m of messages) {
    if (m.role === 'user') {
      out.push({ role: 'user', content: m.text });
    } else if (m.role === 'assistant') {
      const msg: Record<string, unknown> = { role: 'assistant', content: m.text ?? null };
      if (m.toolCalls?.length) {
        msg.tool_calls = m.toolCalls.map((tc, i) => ({
          id: `call_${i}_${Date.now()}`,
          type: 'function',
          function: { name: tc.name, arguments: JSON.stringify(tc.args) },
        }));
      }
      out.push(msg);
    } else {
      for (const c of m.calls) {
        out.push({
          role: 'tool',
          tool_call_id: `call_${c.name}`,
          content: JSON.stringify(c.response),
        });
      }
    }
  }
  return out;
}

async function callOpenAI(
  model: ModelEntry,
  apiKey: string,
  opts: { system: string; messages: NeutralMessage[]; tools: ToolSpec[]; temperature: number },
): Promise<ChatResult> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
    ...(model.extraHeaders ?? {}),
  };
  // OpenRouter recomienda estos headers para rankings
  if (model.baseURL?.includes('openrouter.ai')) {
    headers['HTTP-Referer'] = 'https://gravitylabs.vercel.app';
    headers['X-Title'] = 'Gravity Labs Entrophy';
  }

  const body: Record<string, unknown> = {
    model: model.upstream,
    messages: toOpenAIMessages(opts.system, opts.messages),
    temperature: opts.temperature,
    max_tokens: MAX_OUTPUT_TOKENS,
  };
  if (opts.tools.length) {
    body.tools = opts.tools.map((t) => ({
      type: 'function',
      function: {
        name: t.name,
        description: t.description,
        parameters: toJsonSchema(t.parameters),
      },
    }));
    body.tool_choice = 'auto';
  }

  const res = await fetch(`${model.baseURL}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status}: ${detail.slice(0, 300)}`);
  }
  const data = (await res.json()) as {
    choices?: {
      message?: {
        content?: string | null;
        tool_calls?: { function?: { name?: string; arguments?: string } }[];
      };
    }[];
  };
  const msg = data.choices?.[0]?.message ?? {};
  const toolCalls: ToolCall[] = (msg.tool_calls ?? [])
    .filter((tc) => tc.function?.name)
    .map((tc) => {
      let args: Record<string, unknown> = {};
      try {
        args = JSON.parse(tc.function!.arguments ?? '{}') as Record<string, unknown>;
      } catch {
        args = {};
      }
      return { name: tc.function!.name!, args };
    });
  return { text: msg.content ?? '', toolCalls };
}

// ---------------------------------------------------------------
// Punto de entrada con fallback automático entre modelos
// ---------------------------------------------------------------

export async function chatComplete(
  candidates: ModelEntry[],
  opts: { system: string; messages: NeutralMessage[]; tools: ToolSpec[]; temperature: number },
): Promise<{ result: ChatResult; model: ModelEntry }> {
  const errors: string[] = [];
  for (const model of candidates) {
    const key = apiKeyFor(model);
    if (!key) continue;
    try {
      const result =
        model.provider === 'gemini'
          ? await callGemini(model, key, opts)
          : await callOpenAI(model, key, opts);
      return { result, model };
    } catch (err) {
      errors.push(`${model.id}: ${err instanceof Error ? err.message : String(err)}`);
      console.warn('[Entrophy] model falló, probando siguiente', model.id, err);
    }
  }
  throw new Error(`Todos los modelos fallaron. ${errors.join(' | ')}`);
}

/** Modelo más barato disponible — para tareas internas (títulos). */
export function cheapestModel(): ModelEntry | null {
  const avail = availableModels();
  if (!avail.length) return null;
  return [...avail].sort((a, b) => a.cost - b.cost)[0];
}
