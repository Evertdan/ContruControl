'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { useOffline } from '@/components/offline/sync';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { TextAreaField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { useSend } from '@/components/use-send';
import { permissions } from '@/core/shared/permissions';
import { money } from '../../finanzas/movement-status';
import { canDo, type Order } from '../order';

type Step = 'submit' | 'approve' | 'reopen' | 'reject' | 'cancel';
const asks = {
  submit: { title: '¿Enviar el pedido?', confirm: 'Enviar', detail: 'Toma su folio. Si pasa tu límite, espera autorización antes de compartirse.' },
  approve: { title: '¿Autorizar este pedido?', confirm: 'Autorizar', detail: 'Ya se podrá compartir con el proveedor y recibir.' },
  reopen: { title: '¿Regresar a borrador?', confirm: 'Regresar a borrador', detail: 'Conserva su folio, pero tendrá que autorizarse otra vez.' },
};
const reasons = {
  reject: { title: 'Rechazar pedido', confirm: 'Rechazar pedido', detail: () => 'Quien lo hizo verá el motivo y podrá corregirlo.' },
  cancel: { title: 'Cancelar pedido', confirm: 'Cancelar pedido', detail: ({ status, project_id, subtotal_cents }: Order) => (status === 'approved' ? `${project_id ? `Se liberan ${money(subtotal_cents)} del presupuesto. ` : ''}Avisa al proveedor: no le llega ningún mensaje automático.` : 'No se puede deshacer.') },
};

/** What this person can do now with the order. The server checks each one again. */
export function Decide({ order, onChange }: { order: Order; onChange: () => void }) {
  const member = useMember();
  const { syncNow } = useOffline();
  const { busy, problem, send } = useSend();
  const [step, setStep] = useState<Step>();
  const [reason, setReason] = useState('');
  const [isMissing, setIsMissing] = useState(false);
  const { id, version, status, created_by, submitted_by, required_approver, items } = order;
  const { role } = member.organization;
  const isMine = [created_by, submitted_by].includes(member.userId);
  const canApprove = status === 'pending_approval' && canDo(member, 'order.approve', order) && (role === 'admin' || (!isMine && required_approver !== 'admin'));
  const isUntouched = items.every(({ received_quantity }) => Number(received_quantity) === 0);
  // Once it is approved, only whoever approves orders changes it.
  const canChange = canDo(member, 'order.update', order) && (status !== 'approved' || (isUntouched && Boolean(permissions['order.approve'][role])));
  const close = () => { setStep(undefined); setReason(''); setIsMissing(false); };
  async function run(chosen: Step) {
    const why = reason.trim();
    if (chosen in reasons && why.length < 3) return setIsMissing(true);
    const body = { submit: { version }, approve: { version, decision: 'approved' }, reject: { version, decision: 'rejected', reason: why }, reopen: { version }, cancel: { version, reason: why } }[chosen];
    const done = await send('POST', `/api/purchase-orders/${id}/${chosen === 'approve' || chosen === 'reject' ? 'decide' : chosen}`, body);
    // The phone keeps its own copy, and a draft is edited from there.
    if (done) { onChange(); syncNow(); }
    if (done || !(chosen in reasons)) close();
  }
  const ask = step && step in asks ? (step as keyof typeof asks) : undefined;
  const why = step && step in reasons ? (step as keyof typeof reasons) : undefined;
  if (!canApprove && !canChange) return null;
  return (
    <>
      {problem && !why && <Alert tone="error" action={['VERSION_CONFLICT', 'INVALID_TRANSITION'].includes(problem.code ?? '') ? <Button variant="tertiary" onClick={onChange}>Ver los datos actuales</Button> : undefined}>{problem.message}</Alert>}
      <div className="cc-row">
        {canApprove && <Button onClick={() => setStep('approve')}>Autorizar</Button>}
        {canApprove && <Button variant="secondary" onClick={() => setStep('reject')}>Rechazar</Button>}
        {canChange && status === 'draft' && items.length > 0 && <Button onClick={() => setStep('submit')}>Enviar pedido</Button>}
        {canChange && status === 'draft' && <Link className="cc-btn cc-btn--secondary" href={`/pedidos/nuevo?id=${id}`}>Editar</Link>}
        {canChange && ['rejected', 'approved'].includes(status) && <Button variant="secondary" onClick={() => setStep('reopen')}>{status === 'rejected' ? 'Corregir' : 'Editar'}</Button>}
        {canChange && ['draft', 'pending_approval', 'approved'].includes(status) && <Button variant="tertiary" onClick={() => setStep('cancel')}>Cancelar pedido</Button>}
      </div>
      <ConfirmDialog open={Boolean(ask)} title={ask ? asks[ask].title : ''} confirm={ask ? asks[ask].confirm : ''} danger={false} busy={busy} onConfirm={() => { if (ask) void run(ask); }} onClose={close}>
        <p>{ask && asks[ask].detail}</p>
      </ConfirmDialog>
      {why && (
        <Sheet open title={reasons[why].title} onClose={() => { if (!busy) close(); }}>
          {problem && <Alert tone="error">{problem.message}</Alert>}
          <p>{reasons[why].detail(order)}</p>
          <TextAreaField label="Motivo" rows={3} maxLength={500} value={reason} error={isMissing ? 'Escribe el motivo, de al menos 3 letras.' : problem?.fields.reason} onChange={(event) => { setReason(event.target.value); setIsMissing(false); }} />
          <div className="cc-row">
            <Button variant="secondary" disabled={busy} onClick={close}>Volver</Button>
            <Button variant="danger" busy={busy} onClick={() => void run(why)}>{reasons[why].confirm}</Button>
          </div>
        </Sheet>
      )}
    </>
  );
}
