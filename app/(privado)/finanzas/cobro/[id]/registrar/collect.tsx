'use client';
import { useToday } from '@/components/navigation/today';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { PdfSheet } from '@/components/files/pdf-sheet';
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
import { centsOf } from '@/core/shared/money';
import { attach, type Prepared } from '@/lib/offline/photos';
import { money } from '../../../movement-status';
import type { Account, WholeAccount } from '../../account';
import { LateAdvanceNotice } from '../../late-advance';

type Done = { payment: { id: string; amount_cents: number; withheld_cents: number }; receivable: Account; /** The money came in, but its receipt did not stay. */ lostFiles: boolean };

/** What a client paid, all or a part. */
export function Collect({ id }: { id: string }) {
  const { status, data: account, reload } = useLoad<WholeAccount>(`/api/receivables/${id}`);
  const [done, setDone] = useState<Done>();
  return (
    <Screen title="Registrar cobro" subtitle={account && `${account.description} · ${account.debtor_name}`} back={`/finanzas/cobro/${id}`} needs="income.create">
      {done ? <Registered id={id} done={done} late={account?.late_advance} /> : (
        <>
          {status === undefined && !account && <LoadingList label="Cargando la cuenta" />}
          {status === 404 && <Message title="No encontramos esta cuenta" detail="Vuelve a la lista para elegir otra." />}
          {status !== undefined && status !== 404 && !account && <LoadProblem status={status} title="No pudimos cargar la cuenta" onRetry={reload} />}
          {account && (account.pending_cents > 0 ? <Form key={account.pending_cents} account={account} onDone={(saved) => { setDone(saved); reload(); }} onReload={reload} /> : <Message title={account.status === 'paid' ? 'Esta cuenta ya está pagada' : 'Esta cuenta está cancelada'} detail="No hay nada por cobrar." />)}
        </>
      )}
    </Screen>
  );
}

function Form({ account, onDone, onReload }: { account: WholeAccount; onDone: (done: Done) => void; onReload: () => void }) {
  const { store, syncNow } = useOffline();
  const { busy, problem, send } = useSend();
  const today = useToday();
  // The same while it is open: a lost answer does not collect twice.
  const [id] = useState(() => crypto.randomUUID());
  const [amount, setAmount] = useState(() => (account.pending_cents / 100).toFixed(2));
  const [withheld, setWithheld] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('transfer');
  const [files, setFiles] = useState<Prepared[]>([]);
  const [wrong, setWrong] = useState<{ amount?: string; withheld?: string }>({});
  const url = `/api/receivables/${account.id}`;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const cents = centsOf(amount) ?? 0;
    const kept = withheld.trim() ? centsOf(withheld) : 0;
    const found = cents <= 0 ? { amount: 'Escribe un monto mayor a cero.' } : cents > account.pending_cents ? { amount: 'El monto es mayor a lo que falta por cobrar.' }
      : kept === undefined ? { withheld: 'Escribe la retención en pesos.' } : cents + kept > account.pending_cents ? { withheld: 'Lo recibido y lo retenido suman más de lo que falta por cobrar.' } : undefined;
    setWrong(found ?? {});
    if (found) return;
    const paid_on = String(new FormData(event.currentTarget).get('paid_on') ?? '');
    const saved = await send<Omit<Done, 'lostFiles'>>('POST', `${url}/payments`, { id, amount_cents: cents, ...(kept ? { withheld_cents: kept } : {}), paid_on, payment_method: method });
    if (saved) onDone({ ...saved, lostFiles: files.length > 0 && !(await keepFiles(saved.payment.id)) });
  }
  /** They belong to the income of this payment, and wait in the phone like any other receipt. */
  async function keepFiles(paymentId: string): Promise<boolean> {
    const income = (await send<WholeAccount>('GET', url))?.payments.find((one) => one.id === paymentId)?.transaction_id;
    if (!store || !income) return false;
    try {
      await attach(store, income, files);
      syncNow();
      return true;
    } catch {
      return false;
    }
  }
  const { fields = {} } = problem ?? {};
  return (
    <form className="cc-form" onSubmit={submit} noValidate>
      {problem && <Alert tone="error" action={problem.code === 'INVALID_TRANSITION' || fields.amount_cents || fields.withheld_cents ? <Button variant="tertiary" onClick={onReload}>Ver los datos actuales</Button> : undefined}>{problem.message}</Alert>}
      {account.late_advance && <Alert tone="warning">La última estimación, {account.late_advance.folio}, ya se envió sin descontar este anticipo. Si lo cobras, tu cliente pagaría de más.</Alert>}
      <dl className="cc-card cc-facts">
        <div><dt>Total</dt><dd>{money(account.total_cents)}</dd></div>
        <div><dt>Cobrado antes</dt><dd>{money(account.paid_cents - account.withheld_cents)}</dd></div>
        {account.withheld_cents > 0 && <div><dt>ISR retenido antes</dt><dd>{money(account.withheld_cents)}</dd></div>}
        <div className="cc-facts__total"><dt>Saldo</dt><dd>{money(account.pending_cents)}</dd></div>
      </dl>
      <TextField label="¿Cuánto recibiste?" inputMode="decimal" autoComplete="off" value={amount} error={wrong.amount ?? fields.amount_cents} hint="Puedes registrar un pago parcial." onChange={(event) => { setAmount(event.target.value); setWrong({}); }} />
      <TextField label="ISR retenido (opcional)" inputMode="decimal" autoComplete="off" value={withheld} error={wrong.withheld ?? fields.withheld_cents} hint="En pesos, si tu cliente te lo descontó. No cuenta como dinero recibido." onChange={(event) => { setWithheld(event.target.value); setWrong({}); }} />
      <TextField label="Fecha" type="date" name="paid_on" max={today} defaultValue={today} error={fields.paid_on} />
      <fieldset className="cc-choices">
        <legend>¿Cómo te pagaron?</legend>
        <div className="cc-options">{(Object.keys(paymentMethods) as PaymentMethod[]).map((one) => <label key={one} className="cc-choice"><input type="radio" name="payment_method" checked={method === one} onChange={() => setMethod(one)} />{paymentMethods[one]}</label>)}</div>
      </fieldset>
      <Receipts files={files} disabled={busy} onChange={setFiles} />
      <Button type="submit" busy={busy}>Registrar cobro</Button>
    </form>
  );
}

function Registered({ id, done: { payment, receivable, lostFiles }, late }: { id: string; done: Done; late: WholeAccount['late_advance'] }) {
  const [isSharing, setIsSharing] = useState(false);
  const left = receivable.pending_cents;
  const received = `ecibiste ${money(payment.amount_cents)}${payment.withheld_cents > 0 ? ` y te retuvieron ${money(payment.withheld_cents)} de ISR` : ''}.`;
  return (
    <StatePanel icon="check" title="Cobro registrado" detail={left > 0 ? `R${received} Quedan ${money(left)} por cobrar.` : payment.withheld_cents > 0 ? `«${receivable.description}» quedó pagada: r${received}` : `«${receivable.description}» quedó pagada por ${money(receivable.total_cents)}.`}>
      {lostFiles && <Alert tone="warning">El cobro quedó guardado, pero no su comprobante.</Alert>}
      {late && late.collected_cents > 0 && <LateAdvanceNotice late={late} />}
      <Button onClick={() => setIsSharing(true)}>Compartir recibo</Button>
      <Link className="cc-btn cc-btn--secondary" href="/finanzas">Volver a Finanzas</Link>
      {isSharing && <PdfSheet title="Recibo de cobro" address={`/api/receivables/${id}/payments/${payment.id}/pdf`} gone="No encontramos este cobro." name={`Recibo ${receivable.description}`} onClose={() => setIsSharing(false)} />}
    </StatePanel>
  );
}
