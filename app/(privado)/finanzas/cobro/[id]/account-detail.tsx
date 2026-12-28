'use client';
import Link from 'next/link';
import { useState } from 'react';
import { PdfSheet } from '@/components/files/pdf-sheet';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { TextAreaField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { paymentMethods } from '@/core/finance/domain/expense';
import { addDays, formatDay, todayIn } from '@/core/shared/dates';
import { permissions } from '@/core/shared/permissions';
import { money } from '../../movement-status';
import { type Payment, stateOf, type WholeAccount } from '../account';
import { Cancel } from './cancel';
import { EditAccount } from './edit-account';

/** What is owed of one account, and each payment that already came in. */
export function AccountDetail({ id }: { id: string }) {
  const { status, data: account, reload } = useLoad<WholeAccount>(`/api/receivables/${id}`);
  const [today] = useState(() => todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone, new Date()));
  const { organization: { role } } = useMember();
  const [canCollect, canCancel] = [Boolean(permissions['income.create'][role]), Boolean(permissions['income.update'][role])];
  const [isReminding, setIsReminding] = useState(false);
  /** The account itself, or one of its payments. */
  const [cancelling, setCancelling] = useState<{ payment?: Payment }>();
  const [isEditing, setIsEditing] = useState(false);
  const [printing, setPrinting] = useState<Payment>();
  const state = account && stateOf({ status: account.status, due: account.due_date < today ? 'overdue' : account.due_date <= addDays(today, 7) ? 'soon' : 'later' });
  return (
    <Screen title={account?.description ?? 'Cuenta por cobrar'} subtitle={account?.debtor_name} back="/finanzas/cobro" needs="income.read">
      {status === undefined && <LoadingList label="Cargando la cuenta" />}
      {status === 404 && <Message title="No encontramos esta cuenta" detail="Vuelve a la lista para elegir otra." />}
      {status !== undefined && status !== 404 && !account && <LoadProblem status={status} title="No pudimos cargar la cuenta" onRetry={reload} />}
      {account && state && (
        <>
          <section className="cc-card" aria-label="Saldo">
            <Badge {...state}>{state.label}</Badge>
            <dl className="cc-facts">
              <div><dt>Total</dt><dd>{money(account.total_cents)}</dd></div>
              <div><dt>Cobrado</dt><dd>{money(account.paid_cents)}</dd></div>
              <div className="cc-facts__total"><dt>Saldo</dt><dd>{money(account.pending_cents)}</dd></div>
              <div><dt>Vence</dt><dd>{formatDay(account.due_date)}</dd></div>
            </dl>
            {account.project_id && <Link href={`/proyectos/${account.project_id}`}>Ver la obra</Link>}
          </section>
          <div className="cc-row">
            {canCollect && account.pending_cents > 0 && <Link className="cc-btn cc-btn--primary" href={`/finanzas/cobro/${id}/registrar`}>Registrar cobro</Link>}
            {account.reminder && <Button variant="secondary" onClick={() => setIsReminding(true)}>Recordar por WhatsApp</Button>}
            {canCancel && ['advance', 'other'].includes(account.source_type) && account.pending_cents > 0 && <Button variant="secondary" onClick={() => setIsEditing(true)}>Editar</Button>}
            {canCancel && account.source_type !== 'estimate' && account.status === 'open' && <Button variant="tertiary" onClick={() => setCancelling({})}>Cancelar cuenta</Button>}
          </div>
          <section className="cc-card cc-section" aria-labelledby="payments">
            <h2 id="payments">Cobros</h2>
            {account.payments.length === 0 && <p className="cc-note">Aún no hay cobros.</p>}
            <ul className="cc-divided">{account.payments.map((one) => <li key={one.id}><Received payment={one} onPrint={() => setPrinting(one)} {...(canCancel && !one.cancelled_at && { onCancel: () => setCancelling({ payment: one }) })} /></li>)}</ul>
          </section>
          {isEditing && <EditAccount account={account} onClose={() => setIsEditing(false)} onDone={() => { setIsEditing(false); reload(); }} />}
          {cancelling && <Cancel account={account} {...cancelling} onClose={() => setCancelling(undefined)} onDone={() => { setCancelling(undefined); reload(); }} />}
          {printing && <PdfSheet title="Recibo de cobro" address={`/api/receivables/${id}/payments/${printing.id}/pdf`} gone="No encontramos este cobro." name={`Recibo ${account.description} ${printing.paid_on}`} onClose={() => setPrinting(undefined)} />}
          {isReminding && account.reminder && <Remind reminder={account.reminder} name={account.debtor_name} onClose={() => setIsReminding(false)} />}
        </>
      )}
    </Screen>
  );
}

function Received({ payment: { transaction_id, paid_on, amount_cents, payment_method, cancelled_at, cancel_reason }, onPrint, onCancel }: { payment: Payment; onPrint: () => void; onCancel?: () => void }) {
  return (
    <div className="cc-split">
      <div>
        <Link href={`/finanzas/${transaction_id}`}>{formatDay(paid_on)}</Link>
        <p className="cc-note">{paymentMethods[payment_method]}</p>
        {cancelled_at && <p><Badge tone="neutral" icon="close">Cancelado</Badge> {cancel_reason}</p>}
      </div>
      <div>
        <strong>{money(amount_cents)}</strong>
        <Button variant="tertiary" aria-label={`Recibo del ${formatDay(paid_on)}`} onClick={onPrint}>Recibo</Button>
        {onCancel && <Button variant="tertiary" aria-label={`Cancelar el cobro del ${formatDay(paid_on)}`} onClick={onCancel}>Cancelar</Button>}
      </div>
    </div>
  );
}

/** The server wrote the message; the person can change it, and sends it. */
function Remind({ reminder: { message: proposed, url }, name, onClose }: { reminder: { message: string; url: string }; name: string; onClose: () => void }) {
  const [message, setMessage] = useState(proposed);
  return (
    <Sheet open title="Recordar cobro" onClose={onClose}>
      <p><strong>{name}</strong><span className="cc-note cc-block">Por WhatsApp</span></p>
      <TextAreaField label="Mensaje" rows={4} maxLength={1000} value={message} onChange={(event) => setMessage(event.target.value)} />
      <p className="cc-note">Se abre WhatsApp con el mensaje listo. Tú decides si lo envías.</p>
      <a className="cc-btn cc-btn--primary" href={`${url.split('?')[0]}?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer" onClick={onClose}>Abrir WhatsApp</a>
    </Sheet>
  );
}
