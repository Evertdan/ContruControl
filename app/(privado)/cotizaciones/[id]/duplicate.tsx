'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField } from '@/components/ui/field';
import { LoadMore } from '@/components/ui/load-more';
import { Sheet } from '@/components/ui/sheet';
import { useList } from '@/components/use-list';
import { useSend } from '@/components/use-send';

type Named = { id: string; name: string };

/** A draft with the same concepts, at the cost that they have today, for the same client or another. */
export function Duplicate({ id, client, onClose }: { id: string; client?: Named; onClose: () => void }) {
  const router = useRouter();
  const { busy, problem, send } = useSend();
  const { rows, status, next } = useList<Named>('/api/clients', { limit: '100' });
  const [clientId, setClientId] = useState(client?.id ?? '');
  // Sending it again after losing the signal does not create another copy.
  const [newId] = useState(() => crypto.randomUUID());
  const others = (rows ?? []).filter((one) => one.id !== client?.id);
  async function copy() {
    if (await send('POST', `/api/quotes/${id}/duplicate`, { id: newId, client_id: clientId || null })) router.push(`/cotizaciones/${newId}/editar`);
  }
  return (
    <Sheet open title="Duplicar cotización" onClose={() => { if (!busy) onClose(); }}>
      <p>Se crea un borrador con los mismos conceptos y los costos actuales de tu catálogo.</p>
      {problem && <Alert tone="error">{problem.message}</Alert>}
      <SelectField label="Cliente" value={clientId} error={problem?.fields.client_id} hint={status !== undefined && !rows ? 'No pudimos cargar a los demás clientes.' : undefined} onChange={(event) => setClientId(event.target.value)}>
        <option value="">Elegir después</option>
        {[...(client ? [client] : []), ...others].map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
      </SelectField>
      <LoadMore {...next} />
      <div className="cc-row">
        <Button variant="secondary" disabled={busy} onClick={onClose}>Volver</Button>
        <Button busy={busy} onClick={copy}>Crear borrador</Button>
      </div>
    </Sheet>
  );
}
