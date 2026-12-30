'use client';
import { type FormEvent, useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { useSend } from '@/components/use-send';
import { centsOf } from '@/core/shared/money';
import { permissions } from '@/core/shared/permissions';
import type { Product } from '../product';

const written = (cents: number) => (cents / 100).toFixed(2);
type Entry = { text: string; /** The one of this change: sending it again does not repeat it. */ id: string };

/** Several prices at once. Each one is saved on its own, and only the ones that changed. */
export function UpdatePrices({ products, onDone, onClose }: { products: Product[]; onDone: (count: number) => void; onClose: () => void }) {
  const { organization: { role } } = useMember();
  const { busy, problem, send } = useSend();
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  const [saved, setSaved] = useState<Record<string, number>>({});
  const [failed, setFailed] = useState<string>();
  const priceOf = (one: Product) => saved[one.id] ?? one.current_price_cents;
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const done = { ...saved };
    for (const one of products) {
      const entry = entries[one.id];
      const cents = entry && (centsOf(entry.text) ?? 0);
      if (!entry || cents === priceOf(one)) continue;
      if (!(await send('POST', `/api/products/${one.id}/prices`, { id: entry.id, price_cents: cents }))) {
        setFailed(one.id);
        setSaved(done);
        return;
      }
      done[one.id] = cents!;
    }
    onDone(Object.keys(done).length);
  }
  const close = () => { if (!busy) { if (Object.keys(saved).length > 0) onDone(Object.keys(saved).length); else onClose(); } };
  return (
    <Sheet open side title="Actualizar precios" onClose={close}>
      <form method="post" className="cc-form" onSubmit={submit} noValidate>
        {problem && <Alert tone="error">{problem.message}{Object.keys(saved).length > 0 && ' Los anteriores ya se guardaron.'}</Alert>}
        {products.map((one) => (
          <TextField
            key={one.id} label={`${one.name}, ${one.unit}`} inputMode="decimal" value={entries[one.id]?.text ?? written(one.current_price_cents)} error={failed === one.id ? problem?.fields.price_cents : undefined}
            onChange={({ target }) => setEntries((all) => ({ ...all, [one.id]: { text: target.value, id: crypto.randomUUID() } }))}
          />
        ))}
        <Alert tone="info">No cambia pedidos ya creados.{!permissions['product.lower_price'][role] && ' Para bajar un precio, pídelo a un gerente o a un Admin.'}</Alert>
        <div className="cc-row">
          <Button variant="secondary" className="cc-only-desktop" onClick={close}>Cancelar</Button>
          <Button type="submit" busy={busy}>Guardar</Button>
        </div>
      </form>
    </Sheet>
  );
}
