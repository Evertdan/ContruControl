'use client';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { Receipts } from '@/components/files/receipts';
import { Screen } from '@/components/navigation/screen';
import { useOffline } from '@/components/offline/sync';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/field';
import { LoadingList, LoadProblem, Message, StatePanel } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { type PaymentMethod, paymentMethods } from '@/core/finance/domain/expense';
import { formatDay, todayIn } from '@/core/shared/dates';
import { centsOf } from '@/core/shared/money';
import { attach, type Prepared } from '@/lib/offline/photos';
import { money } from '../../../movement-status';
import type { WholePayable } from '../../payable';

type Done = { account: WholePayable; amount: number; /** The payment is saved, but its receipt did not stay. */ lostFiles: boolean };

/** What was paid to a supplier, all or a part. */
export function Pay({ id }: { id: string }) {
  const { status, data: account, reload } = useLoad<WholePayable>(`/api/payables/${id}`);
  const [done, setDone] = useState<Done>();
  return (
    <Screen title="Registrar pago" subtitle={account && [account.supplier, account.order_folio].filter(Boolean).join(' · ')} back={`/finanzas/pagar/${id}`} needs="order.pay">
      {done ? <Registered {...done} /> : (
        <>
          {status === undefined && !account && <LoadingList label="Cargando la cuenta" />}
          {status === 404 && <Message title="No encontramos esta cuenta" detail="Vuelve a la lista para elegir otra." />}
          {status !== undefined && status !== 404 && !account && <LoadProblem status={status} title="No pudimos cargar la cuenta" onRetry={reload} />}
          {account && (account.pending_cents > 0 ? <Form key={account.pending_cents} account={account} onDone={setDone} onReload={reload} /> : <Message title={account.status === 'paid' ? 'Esta cuenta ya está pagada' : 'Esta cuenta está cancelada'} detail="No hay nada por pagar." />)}
        </>
      )}
    </Screen>
  );
}

function Form({ account, onDone, onReload }: { account: WholePayable; onDone: (done: Done) => void; onReload: () => void }) {
  const { store, syncNow } = useOffline();
  const { busy, problem, send } = useSend();
  const [today] = useState(() => todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone, new Date()));
  // The same while it is open: a lost answer does not pay twice.
  const [id] = useState(() => crypto.randomUUID());
  const [amount, setAmount] = useState(() => (account.pending_cents / 100).toFixed(2));
  const [method, setMethod] = useState<PaymentMethod>('transfer');
  const [files, setFiles] = useState<Prepared[]>([]);
  const [wrong, setWrong] = useState<string>();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const cents = centsOf(amount) ?? 0;
    const problemOfAmount = cents <= 0 ? 'Escribe un monto mayor a cero.' : cents > account.pending_cents ? 'El monto es mayor a lo que debes.' : undefined;
    setWrong(problemOfAmount);
    if (problemOfAmount) return;
    const paid_on = String(new FormData(event.currentTarget).get('paid_on') ?? '');
    const saved = await send<WholePayable>('POST', `/api/payables/${account.id}/payments`, { id, amount_cents: cents, paid_on, payment_method: method });
    if (saved) onDone({ account: saved, amount: cents, lostFiles: files.length > 0 && !(await keepFiles(saved.payments.find((one) => one.id === id)?.transaction_id)) });
  }
  /** They belong to the money that went out, and wait in the phone like any other receipt. */
  async function keepFiles(movementId: string | null | undefined): Promise<boolean> {
    if (!store || !movementId) return false;
    try {
      await attach(store, movementId, files);
      syncNow();
      return true;
    } catch {
      return false;
    }
  }
  const { fields = {} } = problem ?? {};
  return (
    <form className="cc-form" onSubmit={submit} noValidate>
      {problem && <Alert tone="error" action={problem.code === 'INVALID_TRANSITION' || fields.amount_cents ? <Button variant="tertiary" onClick={onReload}>Ver los datos actuales</Button> : undefined}>{problem.message}</Alert>}
      <dl className="cc-card cc-facts">
        <div className="cc-facts__total"><dt>Saldo</dt><dd>{money(account.pending_cents)}</dd></div>
        <div><dt>Vence</dt><dd>{formatDay(account.due_date)}</dd></div>
      </dl>
      <TextField label="¿Cuánto pagaste?" inputMode="decimal" autoComplete="off" value={amount} error={wrong ?? fields.amount_cents} hint="Puedes registrar un pago parcial." onChange={(event) => { setAmount(event.target.value); setWrong(undefined); }} />
      <TextField label="Fecha" type="date" name="paid_on" max={today} defaultValue={today} error={fields.paid_on} />
      <fieldset className="cc-choices">
        <legend>Forma de pago</legend>
        <div className="cc-options">{(Object.keys(paymentMethods) as PaymentMethod[]).map((one) => <label key={one} className="cc-choice"><input type="radio" name="payment_method" checked={method === one} onChange={() => setMethod(one)} />{paymentMethods[one]}</label>)}</div>
      </fieldset>
      <Receipts files={files} disabled={busy} onChange={setFiles} />
      <Button type="submit" busy={busy}>Registrar pago</Button>
    </form>
  );
}

function Registered({ account: { supplier, pending_cents, total_cents }, amount, lostFiles }: Done) {
  return (
    <StatePanel icon="check" title="Pago registrado" detail={pending_cents > 0 ? `Pagaste ${money(amount)} a ${supplier}. Quedan ${money(pending_cents)} por pagar.` : `La cuenta de ${supplier} quedó pagada por ${money(total_cents)}.`}>
      {lostFiles && <Alert tone="warning">El pago quedó guardado, pero no su comprobante.</Alert>}
      <Link className="cc-btn cc-btn--primary" href="/finanzas/pagar">Ver lo que debes</Link>
    </StatePanel>
  );
}
