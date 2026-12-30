'use client';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextAreaField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { useSend } from '@/components/use-send';
import { money } from '../../movement-status';
import type { Payment, WholeAccount } from '../account';

/** Of a payment that did not arrive or, without one, of an account that nobody will pay. */
export function Cancel({ account, payment, onClose, onDone }: { account: WholeAccount; payment?: Payment; onClose: () => void; onDone: () => void }) {
  const { busy, problem, send } = useSend();
  const [reason, setReason] = useState('');
  const name = payment ? 'cobro' : 'cuenta';
  async function cancel() {
    if (await send('POST', `/api/receivables/${account.id}${payment ? `/payments/${payment.id}` : ''}/cancel`, { version: (payment ?? account).version, reason })) onDone();
  }
  const isOld = problem?.code === 'VERSION_CONFLICT' || problem?.code === 'INVALID_TRANSITION';
  return (
    <Sheet open title={`Cancelar ${name}`} onClose={() => { if (!busy) onClose(); }}>
      {problem && <Alert tone="error" action={isOld && <Button variant="tertiary" onClick={onDone}>Ver los datos actuales</Button>}>{problem.message}</Alert>}
      <p>{payment ? `${account.debtor_name} vuelve a deber ${money(payment.amount_cents + payment.withheld_cents)} y su ingreso se cancela${payment.withheld_cents > 0 ? ', con el ISR retenido' : ''}.` : `Ya no se cobrarán ${money(account.pending_cents)} a ${account.debtor_name}.`} El registro queda en el historial con tu nombre y el motivo.</p>
      <TextAreaField label="Motivo" rows={2} maxLength={500} value={reason} error={problem?.fields.reason} onChange={(event) => setReason(event.target.value)} />
      <div className="cc-row">
        <Button variant="secondary" disabled={busy} onClick={onClose}>Conservar {name}</Button>
        <Button variant="danger" busy={busy} onClick={() => void cancel()}>Cancelar {name}</Button>
      </div>
    </Sheet>
  );
}
