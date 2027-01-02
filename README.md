# Gravity Labs

Panel de administración y sitio público de **Gravity Labs**: gestión de licencias, cotizaciones, clientes, productos, catálogo de descargas, cobranzas, dispositivos, operadores, claves API, workspace, reportes gerenciales y un asistente de IA interno (**Entrophy**).

## Stack

- **Next.js 16.5.3** (App Router, Turbopack) + **React 19** + **TypeScript**
- **Tailwind CSS 4** + `lucide-react` para iconos
- **Supabase** (Auth + Postgres + RLS) como backend y base de datos
- **Vercel Blob** para archivos del catálogo de descargas (subida directa desde el navegador con client tokens)
- **pdfkit** (PDF con membrete), **xlsx** (Excel multi-hoja) y CSV para reportes
- **@google/genai** para el asistente Entrophy (modelos Gemini, modo orquesta multi-modelo)
- Desplegado en **Vercel** (`gravitylabs.vercel.app`)

## Estructura principal

```
app/
  page.tsx                  Landing pública (hero, descargas, FAQ, contacto)
  login/                    Inicio de sesión (Supabase Auth)
  descargas/                Catálogo público de descargas con contadores
  admin/                    Panel de administración (protegido por rol admin)
    page.tsx                Dashboard con KPIs (incl. descargas 24h/totales)
    licencias/              Emisión, renovación, certificado PDF, eventos
    cotizaciones/           Cotizador con PDF exportable
    clientes/               CRM de clientes y facturación
    productos/              Catálogo de productos y rentabilidad
    descargas/              Gestión del catálogo público (apps, builds, visibilidad)
    cobranza/               Control de cobros y cartera
    dispositivos/           Dispositivos vinculados a licencias
    operadores/             Cuentas y roles del equipo
    api-keys/               Claves API y últimos usos
    workspace/              Notas y documentos del equipo
    reportes/               25 reportes gerenciales → PDF / XLSX / CSV
    asistente/              Chat con Entrophy (IA)
    debug/                  Logs de debug y health checks
  api/
    asistente/              Chat, chats, modelos, resumen (con TOTP para acciones críticas)
    reportes/[id]           Exportación de reportes (?format=pdf|xlsx|csv&from=&to=)
    descargas/track|stats   Analytics público de descargas (sendBeacon + contadores)
    blob-upload             Client tokens de Vercel Blob
    health, debug-log       Health checks y logs del cliente
  lib/                      Clientes Supabase, helpers compartidos
supabase/migrations/        Migraciones SQL (aplicar con `npx supabase db push --remote`)
```

## Módulos destacados

### Reportes gerenciales (`/admin/reportes`)
25 reportos orientados a decisiones de negocio en 5 áreas (Finanzas, Comercial, Operación, IT, Gestión): KPIs, tablas, hallazgos en lenguaje de negocio, filtro de fechas y exportación a **PDF con membrete** (mismo estilo que las constancias), **Excel** multi-hoja y **CSV** con BOM. Solo administradores.

### Entrophy — asistente IA (`/admin/asistente`)
Chat con asistente Gemini integrado al panel: memoria de conversaciones por operador, personalización (nombre, tono, instrucciones, modo feedback), selector de modelo (`auto`/`fast`/`max`/`ensemble`/`orchestra` con estrategias compare/synthesize/refine/sections/split), herramientas que consultan datos reales del panel y **acciones críticas con confirmación TOTP**. UI completa: sidebar con buscador y agrupación temporal, Markdown rico con bloques de código copiables, acciones por mensaje (copiar/regenerar/feedback), chips de contexto, comandos `/`, animación de escritura y ventana flotante redimensionable/arrastrable.

### Descargas públicas (`/descargas`)
Catálogo de apps con releases por plataforma, badges de descargas y analítica de clicks (`download_events`) que alimenta los KPIs del dashboard y el reporte "Descargas públicas".

## Variables de entorno

| Variable | Uso |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | URL del proyecto Supabase |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Clave anónima (cliente) |
| `SUPABASE_SERVICE_ROLE_KEY` | Solo servidor (admin, saltar RLS) |
| `BLOB_READ_WRITE_TOKEN` | Vercel Blob (subida de instaladores). En Vercel se inyecta automáticamente si el store está conectado |
| `GEMINI_API_KEY` | Entropy — Gemini (default) |
| `GEMINI_MODEL` | Modelo Gemini opcional (override) |
| `OPENAI_API_KEY` | Entropy — modelos OpenAI del registry |
| `VERCEL_OIDC_TOKEN` | Automático en Vercel (auth de Blob por OIDC) |

## Desarrollo

```bash
npm install
npm run dev        # http://localhost:3000
npm run build      # build de producción
npm run lint       # eslint
npx tsc --noEmit   # typecheck
```

### Base de datos

Las migraciones viven en `supabase/migrations/`. Para aplicarlas:

```bash
npx supabase db push --remote
```

## Deploy

Conectado a Vercel: cada push a `main` despliega producción automáticamente. Variables de entorno configuradas en el dashboard de Vercel (las de Blob se inyectan solas al conectar el store).
