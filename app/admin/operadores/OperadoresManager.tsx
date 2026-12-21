'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { updateOperator } from '../actions';
import type { Operator, OperatorRole } from '../lib';

export function OperadoresManager({ operator }: { operator: Operator }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function run(input: Parameters<typeof updateOperator>[1]) {
    setError(null);
    startTransition(async () => {
      try {
        await updateOperator(operator.id, input);
        router.refresh();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Error');
      }
    });
  }

  return (
    <div className="flex items-center gap-2">
      <select
        defaultValue={operator.role}
        disabled={pending}
        onChange={(e) => run({ role: e.target.value as OperatorRole })}
        className="rounded-lg border border-space-border bg-space-deep px-2 py-1 text-xs text-bone"
      >
        <option value="analyst">Analista</option>
        <option value="admin">Administrador</option>
        <option value="operator">Operador (legado)</option>
      </select>
      <button
        type="button"
        disabled={pending}
        onClick={() => run({ active: !operator.active })}
        className={`rounded-lg border px-2 py-1 text-xs ${operator.active ? 'border-red-400/30 text-red-300' : 'border-emerald-400/30 text-emerald-300'}`}
      >
        {operator.active ? 'Desactivar' : 'Activar'}
      </button>
      {error && <span className="text-xs text-red-300">{error}</span>}
    </div>
  );
}
