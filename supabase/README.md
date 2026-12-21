# Supabase — Gravity Labs · Licencias VELVET

Todo el backend del panel administrativo vive aquí: migraciones SQL (esquema + RLS + storage)
y la edge function `validate-license` que consumirá **VELVET Prices**.

## 1. Conectar el proyecto

```bash
npm i -g supabase        # si no tienes la CLI
supabase login
supabase link --project-ref <TU_PROJECT_REF>
```

## 2. Base de datos

```bash
supabase db push          # aplica supabase/migrations/*
```

Esto crea:

| Tabla | Propósito |
|---|---|
| `operators` | Operadores del panel (1:1 con `auth.users`), rol `admin`/`operator` |
| `clients` | Clientes con RIF único y datos fiscales |
| `licenses` | Licencias VELVET: vigencia en días, condición de pago, límites, estado |
| `license_events` | Auditoría inmutable (quién, qué, cuándo, TOTP verificado o no) |
| `api_keys` | Claves para la API de validación (solo admin) |
| `settings` | Parámetros: días de "por vencer", TTL de caché, plazo de crédito default |
| `v_licenses` | Vista con `effective_status` y `days_remaining` calculados |

Además crea el bucket privado **`comprobantes`** para evidencias de pago y las
políticas RLS (todo requiere sesión de operador activo; escritura crítica se
refuerza en la app con AAL2/TOTP).

## 3. Edge function de validación

```bash
supabase functions deploy validate-license
```

`VELVET Prices` la consumirá así:

```bash
curl -X POST "$SUPABASE_URL/functions/v1/validate-license" \
  -H "x-api-key: vlv_..." \
  -H "Content-Type: application/json" \
  -d '{ "license_key": "VLVT-XXXX-XXXX-XXXX" }'
# o por RIF: { "rif": "J-12345678-9" } → lista todas las licencias del cliente
```

La respuesta incluye `status` efectivo (`active`, `expiring_soon`, `expired`,
`suspended`, `revoked`, `pending_payment`), `days_remaining`, `limits`
(`max_consultants`, `max_assets`), `payment_status` y datos del cliente.
El `Cache-Control` usa `settings.validation_ttl_seconds` (default 300 s) para
tolerar microcortes sin tumbar la operación.

Las claves se generan en el panel: **API de validación** (solo admin). Se
guarda solo el SHA-256; el valor en claro se muestra una vez.

## 4. Variables de entorno de la app (Next.js)

```bash
cp .env.local.example .env.local
# completar NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY,
# SUPABASE_SERVICE_ROLE_KEY (solo servidor, para invitar operadores)
```

En Supabase Dashboard → Project Settings → API están la URL y las keys.
`SUPABASE_SERVICE_ROLE_KEY` **nunca** debe exponerse al cliente.

## 5. Primer operador (bootstrap)

Como el proyecto está vacío, el primer admin se crea a mano:

1. Supabase Dashboard → **Authentication → Users → Add user** (o invite por email).
2. En **Table Editor → operators**, verifica que el trigger creó la fila y cambia
   `role` a `admin`.
3. Entra a `/admin/login`, ve a **Mi perfil / 2FA** y enrola tu Authenticator.
4. Desde **Operadores** invita al resto del equipo (ellos también deben enrolar TOTP).

## 6. Flujo de seguridad implementado

- Login: email + contraseña (Supabase Auth).
- Acciones críticas (emitir, renovar, extender, revocar): exigen sesión **AAL2**
  — el operador confirma con código TOTP de 6 dígitos; la server action lo
  reverifica con `mfa.getAuthenticatorAssuranceLevel()`.
- Cada acción escribe en `license_events` con `operator_id`, payload y flag
  `totp_verified`. La tabla es inmutable (trigger bloquea UPDATE/DELETE).
- `license_key` formato `VLVT-XXXX-XXXX-XXXX`, única por licencia.
- Comprobantes en bucket privado; descarga solo vía signed URL (5 min).
