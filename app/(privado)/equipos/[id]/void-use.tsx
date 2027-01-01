'use client';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextAreaField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { useSend } from '@/components/use-send';
import { money } from '../../finanzas/movement-status';

type Props = { equipmentId: string; use: { id: string; project: string | null; cost_cents?: number }; onClose: () => void; onDone: () => void };

/** The last use, when it was written wrong. */
export function VoidUse({ equipmentId, use: { id, project, cost_cents = 0 }, onClose, onDone }: Props) {
  const { busy, problem, send } = useSend();
  const [reason, setReason] = useState('');
  async function cancel() {
    if (await send('POST', `/api/equipment/${equipmentId}/events/${id}/void`, { reason })) onDone();
  }
  return (
    <Sheet open title="Anular uso" onClose={() => { if (!busy) onClose(); }}>
      {problem && <Alert tone="error" action={problem.code === 'INVALID_TRANSITION' && <Button variant="tertiary" onClick={onDone}>Ver los datos actuales</Button>}>{problem.message}</Alert>}
      <p>{project && cost_cents > 0 ? `Se quitan ${money(cost_cents)} de los gastos de ${project}, y el contador` : 'El contador'} vuelve a la lectura anterior. El registro queda en el historial con tu nombre y el motivo.</p>
      <p>El combustible no se anula: es un gasto aparte y se cancela en Finanzas.</p>
      <TextAreaField label="Motivo" rows={2} maxLength={500} value={reason} error={problem?.fields.reason} onChange={(event) => setReason(event.target.value)} />
      <div className="cc-row">
        <Button variant="secondary" disabled={busy} onClick={onClose}>Conservar uso</Button>
        <Button variant="danger" busy={busy} onClick={() => void cancel()}>Anular uso</Button>
      </div>
    </Sheet>
  );
}
