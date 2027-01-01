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
import { canDo, voidedBy, type Order } from '../order';

export type Step = 'submit' | 'approve' | 'reopen' | 'reject' | 'cancel';
const asks = {
  submit: { title: '¿Enviar el pedido?', confirm: 'Enviar', detail: 'Toma su folio. Si pasa tu límite, o si registraste tú un producto y nadie más confirmó su precio, espera autorización antes de compartirse.' },
  approve: { title: '¿Autorizar este pedido?', confirm: 'Autorizar', detail: 'Ya se podrá compartir con el proveedor y recibir.' },
  reopen: { title: '¿Regresar a borrador?', confirm: 'Regresar a borrador', detail: 'Conserva su folio, pero tendrá que autorizarse otra vez.' },
};
const reasons = {
  reject: { title: 'Rechazar pedido', confirm: 'Rechazar pedido', detail: () => 'Quien lo hizo verá el motivo y podrá corregirlo.' },
  cancel: { title: 'Cancelar pedido', confirm: 'Cancelar pedido', detail: ({ status, project_id, subtotal_cents, committed_cents = subtotal_cents }: Order) => (status === 'approved' ? `${project_id ? `Se liberan ${money(committed_cents)} del presupuesto. ` : ''}Avisa al proveedor: no le llega ningún mensaje automático.` : 'No se puede deshacer.') },
};

// Once it is approved, only whoever approves orders changes it, and only without deliveries that count.
const canChange = (member: Parameters<typeof canDo>[0], order: Order) => canDo(member, 'order.update', order) && (order.status !== 'approved' || (order.receptions.every(voidedBy) && Boolean(permissions['order.approve'][member.organization.role])));
export const canCancel = (member: Parameters<typeof canDo>[0], order: Order) => ['draft', 'pending_approval', 'approved'].includes(order.status) && canChange(member, order);

/** What this person can do now with the order. The server checks each one again. */
export function Decide({ order, onChange, step, setStep }: { order: Order; onChange: () => void; /** A phone asks to cancel from its options. */ step?: Step; setStep: (step?: Step) => void }) {
  const member = useMember();
  const { syncNow } = useOffline();
  const { busy, problem, send } = useSend();
  const [reason, setReason] = useState('');
  const [isMissing, setIsMissing] = useState(false);
  const { id, version, status, created_by, submitted_by, required_approver, items } = order;
  const { role } = member.organization;
  const isMine = [created_by, submitted_by].includes(member.userId);
  const canApprove = status === 'pending_approval' && canDo(member, 'order.approve', order) && (role === 'admin' || (!isMine && required_approver !== 'admin'));
  const isChangeable = canChange(member, order);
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
  if (!canApprove && !isChangeable) return null;
  return (
    <>
      {problem && !why && <Alert tone="error" action={['VERSION_CONFLICT', 'INVALID_TRANSITION'].includes(problem.code ?? '') ? <Button variant="tertiary" onClick={onChange}>Ver los datos actuales</Button> : undefined}>{problem.message}</Alert>}
      <div className="cc-row">
        {canApprove && <Button onClick={() => setStep('approve')}>Autorizar</Button>}
        {canApprove && <Button variant="secondary" onClick={() => setStep('reject')}>Rechazar</Button>}
        {isChangeable && status === 'draft' && items.length > 0 && <Button onClick={() => setStep('submit')}>Enviar pedido</Button>}
        {isChangeable && status === 'draft' && <Link className="cc-btn cc-btn--secondary" href={`/pedidos/nuevo?id=${id}`}>Editar</Link>}
        {/* The history of a voided delivery uses the lines of the order. */}
        {isChangeable && ['rejected', 'approved'].includes(status) && order.receptions.length === 0 && <Button variant="secondary" onClick={() => setStep('reopen')}>{status === 'rejected' ? 'Corregir' : 'Editar'}</Button>}
        {canCancel(member, order) && <Button variant="tertiary" className="cc-only-desktop" onClick={() => setStep('cancel')}>Cancelar pedido</Button>}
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
