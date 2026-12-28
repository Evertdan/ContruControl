'use client';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextAreaField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { useSend } from '@/components/use-send';
import { money, type Movement } from '../movement-status';

type Props = { movement: Movement; project: string | null; onClose: () => void; onDone: () => void; onReload: () => void };

export function CancelMovement({ movement: { id, version, type, total_cents }, project, onClose, onDone, onReload }: Props) {
  const { busy, problem, send } = useSend();
  const [reason, setReason] = useState('');
  const name = type === 'expense' ? 'gasto' : 'ingreso';
  async function cancel() {
    if (await send('POST', `/api/transactions/${id}/cancel`, { version, reason })) onDone();
  }
  return (
    <Sheet open title={`Cancelar ${name}`} onClose={() => { if (!busy) onClose(); }}>
      {problem && <Alert tone="error" action={problem.code === 'VERSION_CONFLICT' && <Button variant="tertiary" onClick={onReload}>Ver los datos actuales</Button>}>{problem.message}</Alert>}
      <p>{type === 'expense' ? `Se quitan ${money(total_cents)} de ${project ? `los gastos de ${project}` : 'los gastos de la empresa'}.` : `Se quitan ${money(total_cents)} de lo cobrado.`} El registro queda en el historial con tu nombre y el motivo.</p>
      <TextAreaField label="Motivo" rows={2} maxLength={500} value={reason} error={problem?.fields.reason} onChange={(event) => setReason(event.target.value)} />
      <div className="cc-row">
        <Button variant="secondary" disabled={busy} onClick={onClose}>Conservar {name}</Button>
        <Button variant="danger" busy={busy} onClick={() => void cancel()}>Cancelar {name}</Button>
      </div>
    </Sheet>
  );
}
