'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Trash2 } from 'lucide-react';
import { createQuote, updateQuote, type QuoteInput } from '../../actions';
import type { Client, Product, Quote, QuoteItem } from '../../lib';

const inputCls =
  'w-full rounded-xl border border-space-border bg-space-deep px-3 py-2 text-sm text-bone outline-none focus:border-indigo-primary';
const labelCls = 'flex flex-col gap-1 text-xs text-muted';

type ClientLite = Pick<Client, 'id' | 'rif' | 'name' | 'legal_name'>;

interface ItemRow {
  key: string;
  product_id: string; // '' = texto libre
  description: string;
  quantity: string;
  unit_price: string;
}

let rowKey = 0;
const newRow = (partial?: Partial<ItemRow>): ItemRow => ({
  key: `r${++rowKey}`,
  product_id: '',
  description: '',
  quantity: '1',
  unit_price: '',
  ...partial,
});

function money(n: number, currency: string) {
  return `${currency} ${n.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function NuevaCotizacionForm({
  clients,
  products,
  mode,
  initial,
}: {
  clients: ClientLite[];
  products: Product[];
  mode: 'create' | 'edit';
  initial?: { quote: Quote; items: QuoteItem[] };
}) {
  const router = useRouter();
  const q = initial?.quote;

  const [clientMode, setClientMode] = useState<'existing' | 'prospect'>(
    q?.client_id ? 'existing' : 'prospect',
  );
  const [items, setItems] = useState<ItemRow[]>(() =>
    initial?.items.length
      ? initial.items.map((i) =>
          newRow({
            product_id: i.product_id ?? '',
            description: i.description,
            quantity: String(i.quantity),
            unit_price: String(i.unit_price),
          }),
        )
      : [newRow()],
  );
  const [validityDays, setValidityDays] = useState(String(q?.validity_days ?? 15));
  const [currency, setCurrency] = useState(q?.currency ?? 'USD');
  const [taxRate, setTaxRate] = useState(String(q?.tax_rate ?? 16));
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const tax = Number(taxRate) || 0;
  const subtotal = items.reduce(
    (a, i) => a + (Number(i.quantity) || 0) * (Number(i.unit_price) || 0),
    0,
  );
  const taxAmount = (subtotal * tax) / 100;
  const total = subtotal + taxAmount;

  function updateRow(key: string, patch: Partial<ItemRow>) {
    setItems((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }

  function onProductChange(key: string, productId: string) {
    const p = products.find((x) => x.id === productId);
    updateRow(key, {
      product_id: productId,
      description: p ? p.name : '',
    });
  }

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const fd = new FormData(e.currentTarget);

    startTransition(async () => {
      try {
        const input: QuoteInput = {
          client_id: clientMode === 'existing' ? String(fd.get('client_id')) : null,
          prospect_name:
            clientMode === 'prospect' ? String(fd.get('prospect_name') ?? '').trim() : undefined,
          prospect_rif:
            clientMode === 'prospect' ? String(fd.get('prospect_rif') ?? '').trim() : undefined,
          prospect_email:
            clientMode === 'prospect' ? String(fd.get('prospect_email') ?? '').trim() : undefined,
          prospect_phone:
            clientMode === 'prospect' ? String(fd.get('prospect_phone') ?? '').trim() : undefined,
          validity_days: Number(validityDays),
          currency,
          tax_rate: Number(taxRate),
          notes: String(fd.get('notes') ?? '').trim() || undefined,
          internal_notes: String(fd.get('internal_notes') ?? '').trim() || undefined,
          items: items.map((i) => ({
            product_id: i.product_id || null,
            description: i.description,
            quantity: Number(i.quantity),
            unit_price: Number(i.unit_price),
          })),
        };

        const saved = mode === 'edit' && q ? await updateQuote(q.id, input) : await createQuote(input);
        router.push(`/admin/cotizaciones/${saved.id}`);
        router.refresh();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Error al guardar la cotización');
      }
    });
  }

  return (
    <form onSubmit={onSubmit} className="space-y-6">
      {/* Cliente / prospecto */}
      <fieldset className="glass-card space-y-4 p-5">
        <legend className="overline px-1">Cliente o prospecto</legend>
        <div className="flex gap-2">
          {(['existing', 'prospect'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setClientMode(m)}
              className={`rounded-full border px-4 py-1.5 text-xs ${clientMode === m ? 'border-indigo-primary bg-indigo-primary/20 text-bone' : 'border-space-border text-muted'}`}
            >
              {m === 'existing' ? 'Cliente registrado' : 'Prospecto (aún no es cliente)'}
            </button>
          ))}
        </div>

        {clientMode === 'existing' ? (
          <label className={labelCls}>
            Cliente *
            <select name="client_id" required defaultValue={q?.client_id ?? ''} className={inputCls}>
              <option value="">— Elegir —</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · {c.rif}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className={labelCls}>
              Nombre del prospecto *
              <input name="prospect_name" required={clientMode === 'prospect'} defaultValue={q?.prospect_name ?? ''} className={inputCls} />
            </label>
            <label className={labelCls}>
              RIF / Identificación
              <input name="prospect_rif" defaultValue={q?.prospect_rif ?? ''} className={inputCls} />
            </label>
            <label className={labelCls}>
              Email
              <input name="prospect_email" type="email" defaultValue={q?.prospect_email ?? ''} className={inputCls} />
            </label>
            <label className={labelCls}>
              Teléfono
              <input name="prospect_phone" defaultValue={q?.prospect_phone ?? ''} className={inputCls} />
            </label>
          </div>
        )}
      </fieldset>

      {/* Líneas */}
      <fieldset className="glass-card space-y-3 p-5">
        <legend className="overline px-1">Artículos / servicios</legend>
        <div className="hidden grid-cols-[1fr_5rem_8rem_8rem_2rem] gap-2 px-1 text-[11px] uppercase tracking-wide text-muted sm:grid">
          <span>Artículo o servicio</span>
          <span>Cant.</span>
          <span>P. unitario</span>
          <span>Total</span>
          <span />
        </div>
        {items.map((row, idx) => (
          <div key={row.key} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_5rem_8rem_8rem_2rem] sm:items-end">
            <div className="flex gap-2">
              <select
                value={row.product_id}
                onChange={(e) => onProductChange(row.key, e.target.value)}
                className={`${inputCls} sm:max-w-[9rem]`}
                aria-label="Producto del catálogo"
              >
                <option value="">Personalizado</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
              <input
                value={row.description}
                onChange={(e) => updateRow(row.key, { description: e.target.value, product_id: '' })}
                placeholder="Descripción del artículo o servicio"
                required
                className={inputCls}
              />
            </div>
            <input
              type="number"
              min="0.01"
              step="0.01"
              value={row.quantity}
              onChange={(e) => updateRow(row.key, { quantity: e.target.value })}
              placeholder="Cant."
              required
              className={inputCls}
            />
            <input
              type="number"
              min="0"
              step="0.01"
              value={row.unit_price}
              onChange={(e) => updateRow(row.key, { unit_price: e.target.value })}
              placeholder="0.00"
              required
              className={inputCls}
            />
            <span className="hidden pb-2 text-right font-mono text-xs text-muted sm:block">
              {money((Number(row.quantity) || 0) * (Number(row.unit_price) || 0), currency)}
            </span>
            <button
              type="button"
              onClick={() => setItems((rows) => rows.filter((r) => r.key !== row.key))}
              disabled={items.length === 1}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-space-border text-muted hover:text-red-300 disabled:opacity-30"
              aria-label="Quitar línea"
            >
              <Trash2 size={15} />
            </button>
            <span className="text-[11px] text-muted sm:hidden">
              Línea {idx + 1} · {money((Number(row.quantity) || 0) * (Number(row.unit_price) || 0), currency)}
            </span>
          </div>
        ))}
        <button
          type="button"
          onClick={() => setItems((rows) => [...rows, newRow()])}
          className="btn btn-secondary !text-xs"
        >
          <Plus size={14} /> Agregar línea
        </button>
      </fieldset>

      {/* Parámetros */}
      <fieldset className="glass-card space-y-4 p-5">
        <legend className="overline px-1">Condiciones</legend>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <label className={labelCls}>
            Validez (días) *
            <input
              type="number"
              min={1}
              required
              value={validityDays}
              onChange={(e) => setValidityDays(e.target.value)}
              className={inputCls}
            />
          </label>
          <label className={labelCls}>
            Moneda
            <select value={currency} onChange={(e) => setCurrency(e.target.value)} className={inputCls}>
              <option value="USD">USD</option>
              <option value="VES">VES</option>
              <option value="EUR">EUR</option>
            </select>
          </label>
          <label className={labelCls}>
            IVA (%)
            <input
              type="number"
              min={0}
              max={100}
              step="0.01"
              value={taxRate}
              onChange={(e) => setTaxRate(e.target.value)}
              className={inputCls}
            />
          </label>
          <div />
          <label className={`${labelCls} sm:col-span-2`}>
            Condiciones / notas para el cliente
            <textarea name="notes" rows={2} defaultValue={q?.notes ?? ''} placeholder="Vigencia de precios, forma de pago, alcance…" className={inputCls} />
          </label>
          <label className={`${labelCls} sm:col-span-2`}>
            Notas internas (no van al PDF)
            <input name="internal_notes" defaultValue={q?.internal_notes ?? ''} className={inputCls} />
          </label>
        </div>
      </fieldset>

      {/* Totales */}
      <div className="glass-card ml-auto w-full max-w-xs space-y-1 p-4 text-sm">
        <div className="flex justify-between text-muted">
          <span>Subtotal</span>
          <span className="font-mono">{money(subtotal, currency)}</span>
        </div>
        <div className="flex justify-between text-muted">
          <span>IVA ({taxRate || 0}%)</span>
          <span className="font-mono">{money(taxAmount, currency)}</span>
        </div>
        <div className="flex justify-between border-t border-space-border pt-2 font-bold text-bone">
          <span>Total</span>
          <span className="font-mono text-cyan-accent">{money(total, currency)}</span>
        </div>
      </div>

      {error && <p className="rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</p>}

      <button type="submit" disabled={pending} className="btn btn-primary w-full">
        {pending ? 'Guardando…' : mode === 'edit' ? 'Guardar cambios' : 'Crear cotización'}
      </button>
    </form>
  );
}
