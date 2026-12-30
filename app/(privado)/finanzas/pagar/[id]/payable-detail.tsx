'use client';
import { useToday } from '@/components/navigation/today';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { TextAreaField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { paymentMethods } from '@/core/finance/domain/expense';
import { addDays, formatDay } from '@/core/shared/dates';
import { permissions } from '@/core/shared/permissions';
import { stateOf } from '../../cobro/account';
import { money } from '../../movement-status';
import type { Payment, WholePayable } from '../payable';

/** What is owed of one delivery, and each payment that already went out. */
export function PayableDetail({ id }: { id: string }) {
  const { status, data: account, reload } = useLoad<WholePayable>(`/api/payables/${id}`);
  const today = useToday();
  const { organization: { role } } = useMember();
  const [canPay, canCancel] = [Boolean(permissions['order.pay'][role]), Boolean(permissions['payable.cancel'][role])];
  /** The account itself, or one of its payments. */
  const [cancelling, setCancelling] = useState<{ payment?: Payment }>();
  const state = account && stateOf({ status: account.status, due: account.due_date < today ? 'overdue' : account.due_date <= addDays(today, 7) ? 'soon' : 'later' });
  return (
    <Screen title={account?.supplier ?? 'Cuenta por pagar'} subtitle={account && [account.order_folio, account.project_name].filter(Boolean).join(' · ')} back="/finanzas/pagar" needs="payable.read">
      {status === undefined && !account && <LoadingList label="Cargando la cuenta" />}
      {status === 404 && <Message title="No encontramos esta cuenta" detail="Vuelve a la lista para elegir otra." />}
      {status !== undefined && status !== 404 && !account && <LoadProblem status={status} title="No pudimos cargar la cuenta" onRetry={reload} />}
      {account && state && (
        <>
          <section className="cc-card" aria-label="Saldo">
            <Badge {...state}>{state.label}</Badge>
            <dl className="cc-facts">
              <div><dt>Total</dt><dd>{money(account.total_cents)}</dd></div>
              <div><dt>Pagado</dt><dd>{money(account.paid_cents)}</dd></div>
              <div className="cc-facts__total"><dt>Saldo</dt><dd>{money(account.pending_cents)}</dd></div>
              <div><dt>Vence</dt><dd>{formatDay(account.due_date)}</dd></div>
            </dl>
            {account.order_id && <Link href={`/pedidos/${account.order_id}`}>Ver el pedido</Link>}
          </section>
          {canPay && account.pending_cents > 0 && <div className="cc-row"><Link className="cc-btn cc-btn--primary" href={`/finanzas/pagar/${id}/registrar`}>Registrar pago</Link>{canCancel && account.status === 'open' && <Button variant="tertiary" onClick={() => setCancelling({})}>Cancelar cuenta</Button>}</div>}
          <section className="cc-card cc-section" aria-labelledby="payments">
            <h2 id="payments">Pagos</h2>
            {account.payments.length === 0 && <p className="cc-note">Aún no hay pagos.</p>}
            <ul className="cc-divided">{account.payments.map((one) => <li key={one.id}><Paid payment={one} {...(canPay && !one.cancelled_at && { onCancel: () => setCancelling({ payment: one }) })} /></li>)}</ul>
          </section>
          {cancelling && <Cancel account={account} {...cancelling} onClose={() => setCancelling(undefined)} onDone={() => { setCancelling(undefined); reload(); }} />}
        </>
      )}
    </Screen>
  );
}

function Paid({ payment: { transaction_id, paid_on, amount_cents, payment_method, cancelled_at, cancel_reason }, onCancel }: { payment: Payment; onCancel?: () => void }) {
  return (
    <div className="cc-split">
      <div>
        {transaction_id ? <Link href={`/finanzas/${transaction_id}`}>{formatDay(paid_on)}</Link> : formatDay(paid_on)}
        <p className="cc-note">{paymentMethods[payment_method]}</p>
        {cancelled_at && <p><Badge tone="neutral" icon="close">Cancelado</Badge> {cancel_reason}</p>}
      </div>
      <div className="cc-paid__end">
        <strong>{money(amount_cents)}</strong>
        {onCancel && <Button variant="tertiary" aria-label={`Cancelar el pago del ${formatDay(paid_on)}`} onClick={onCancel}>Cancelar</Button>}
      </div>
    </div>
  );
}

/** Of a payment that did not go through or, without one, of an account that nobody will pay. */
function Cancel({ account, payment, onClose, onDone }: { account: WholePayable; payment?: Payment; onClose: () => void; onDone: () => void }) {
  const { busy, problem, send } = useSend();
  const [reason, setReason] = useState('');
  const name = payment ? 'pago' : 'cuenta';
  const effect = payment ? `Vuelves a deber ${money(payment.amount_cents)} a ${account.supplier} y su salida de dinero se cancela.`
    : `Ya no le deberás ${money(account.pending_cents)} a ${account.supplier}. El material ${account.project_id ? 'y su costo se quedan en la obra' : 'se queda en la bodega'}.`;
  async function cancel() {
    if (await send('POST', `/api/payables/${account.id}${payment ? `/payments/${payment.id}` : ''}/cancel`, { version: (payment ?? account).version, reason })) onDone();
  }
  const isOld = problem?.code === 'VERSION_CONFLICT' || problem?.code === 'INVALID_TRANSITION';
  return (
    <Sheet open title={`Cancelar ${name}`} onClose={() => { if (!busy) onClose(); }}>
      {problem && <Alert tone="error" action={isOld && <Button variant="tertiary" onClick={onDone}>Ver los datos actuales</Button>}>{problem.message}</Alert>}
      <p>{effect} El registro queda en el historial con tu nombre y el motivo.</p>
      <TextAreaField label="Motivo" rows={2} maxLength={500} value={reason} error={problem?.fields.reason} onChange={(event) => setReason(event.target.value)} />
      <div className="cc-row">
        <Button variant="secondary" disabled={busy} onClick={onClose}>Conservar {name}</Button>
        <Button variant="danger" busy={busy} onClick={() => void cancel()}>Cancelar {name}</Button>
      </div>
    </Sheet>
  );
}
