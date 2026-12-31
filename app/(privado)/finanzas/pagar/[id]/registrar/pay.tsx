'use client';
import { useToday } from '@/components/navigation/today';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { Receipts } from '@/components/files/receipts';
import { Screen } from '@/components/navigation/screen';
import { useOffline } from '@/components/offline/sync';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField, TextField } from '@/components/ui/field';
import { LoadingList, LoadProblem, Message, StatePanel } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { type PaymentMethod, paymentMethods } from '@/core/finance/domain/expense';
import { recoversVat } from '@/core/shared/cost-vat';
import { centsOf } from '@/core/shared/money';
import { attach, type Prepared } from '@/lib/offline/photos';
import { money } from '../../../movement-status';
import type { WholePayable } from '../../payable';

/** As the design lists them: what a company usually pays with goes first. */
const methods: PaymentMethod[] = ['transfer', 'cash', 'check', 'debit_card', 'credit_card'];

type Done = { account: WholePayable; amount: number; /** The payment is saved, but its receipt did not stay. */ lostFiles: boolean };

/** What was paid to a supplier, all or a part. */
export function Pay({ id }: { id: string }) {
  const { status, data: account, reload } = useLoad<WholePayable>(`/api/payables/${id}`);
  const [done, setDone] = useState<Done>();
  return (
    <Screen title="Registrar pago" subtitle={account?.supplier} back={`/finanzas/pagar/${id}`} needs="order.pay">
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
  const today = useToday();
  // The same while it is open: a lost answer does not pay twice.
  const [id] = useState(() => crypto.randomUUID());
  const [amount, setAmount] = useState(() => money(account.pending_cents).slice(1));
  const [method, setMethod] = useState<PaymentMethod>('transfer');
  const [hasInvoice, setHasInvoice] = useState<boolean>();
  const [files, setFiles] = useState<Prepared[]>([]);
  const [wrong, setWrong] = useState<{ amount?: string | undefined; invoice?: string | undefined }>({});
  // The server decides it with the same rule. An exempt project already has its VAT, and in a warehouse it is the material that costs more.
  const addsVat = account.tax_kind !== 'exempt' && account.tax_cents > 0;
  const effect = account.project_id ? 'se suma al costo' : 'sube el costo del material en bodega';
  const bought = { tax_kind: 'general' as const, has_invoice: true, payment_method: method, total_cents: account.total_cents };
  const isLost = !recoversVat(bought);
  // Without an invoice all of the VAT is lost, not only the one of the fuel.
  const isFuelLost = account.fuel_tax_cents > 0 && hasInvoice !== false && !recoversVat({ ...bought, is_fuel: true });
  const lostFuel = `Combustible en efectivo: ${account.fuel_tax_cents < account.tax_cents ? 'solo el IVA del combustible' : 'el IVA'}`;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const cents = centsOf(amount) ?? 0;
    const wrongAmount = cents <= 0 ? 'Escribe un monto mayor a cero.' : cents > account.pending_cents ? 'El monto es mayor a lo que debes.' : undefined;
    setWrong({ amount: wrongAmount, invoice: hasInvoice === undefined ? 'Indica si tienes la factura.' : undefined });
    if (wrongAmount || hasInvoice === undefined) return;
    const paid_on = String(new FormData(event.currentTarget).get('paid_on') ?? '');
    const saved = await send<WholePayable>('POST', `/api/payables/${account.id}/payments`, { id, amount_cents: cents, paid_on, payment_method: method, has_invoice: hasInvoice });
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
    <form className="cc-form cc-pay" onSubmit={submit} noValidate>
      {problem && <Alert tone="error" action={problem.code === 'INVALID_TRANSITION' || fields.amount_cents ? <Button variant="tertiary" onClick={onReload}>Ver los datos actuales</Button> : undefined}>{problem.message}</Alert>}
      <dl className="cc-card cc-facts">
        {account.order_folio && <div><dt>Pedido</dt><dd>{account.order_folio}</dd></div>}
        <div className="cc-facts__total"><dt>Saldo</dt><dd>{money(account.pending_cents)}</dd></div>
      </dl>
      <TextField label="¿Cuánto pagaste?" inputMode="decimal" autoComplete="off" value={amount} error={wrong.amount ?? fields.amount_cents} hint="Puedes registrar un pago parcial." onChange={(event) => { setAmount(event.target.value); setWrong({ ...wrong, amount: undefined }); }} />
      <div className="cc-pay__when">
        <TextField label="Fecha" type="date" name="paid_on" max={today} defaultValue={today} error={fields.paid_on} />
        <div className="cc-only-desktop">
          <SelectField label="Forma de pago" value={method} onChange={(event) => setMethod(event.target.value as PaymentMethod)}>
            {methods.map((one) => <option key={one} value={one}>{paymentMethods[one]}</option>)}
          </SelectField>
        </div>
      </div>
      <div className="cc-only-phone">
        <fieldset className="cc-choices">
          <legend>Forma de pago</legend>
          <div className="cc-options cc-pay__methods">{methods.map((one) => <label key={one} className="cc-choice"><input type="radio" name="payment_method" checked={method === one} onChange={() => setMethod(one)} />{paymentMethods[one]}</label>)}</div>
        </fieldset>
      </div>
      <fieldset className="cc-choices" aria-describedby={[wrong.invoice && 'no-invoice', addsVat && 'invoice-effect'].filter(Boolean).join(' ') || undefined}>
        <legend>¿Tienes la factura?</legend>
        <div className="cc-options cc-pay__methods">{([[true, 'Sí'], [false, 'No']] as const).map(([value, label]) => <label key={label} className="cc-choice"><input type="radio" name="has_invoice" checked={hasInvoice === value} onChange={() => { setHasInvoice(value); setWrong({ ...wrong, invoice: undefined }); }} />{label}</label>)}</div>
        {addsVat && <p id="invoice-effect" className="cc-note">{isLost ? 'Cuenta de más de $2,000 en efectivo: el IVA' : isFuelLost ? lostFuel : 'Sin factura, el IVA de este pago'} no se recupera y {effect}.</p>}
        {wrong.invoice && <p id="no-invoice" className="cc-field__error" role="alert">{wrong.invoice}</p>}
      </fieldset>
      <Receipts files={files} disabled={busy} onChange={setFiles} />
      <div className="cc-row cc-row--fill">
        <div className="cc-only-desktop"><Link className="cc-btn cc-btn--secondary" href={`/finanzas/pagar/${account.id}`}>Cancelar</Link></div>
        <Button type="submit" busy={busy}>Registrar pago</Button>
      </div>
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
