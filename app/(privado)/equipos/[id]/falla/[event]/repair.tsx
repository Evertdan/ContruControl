'use client';
import { type FormEvent, useState } from 'react';
import { Receipts } from '@/components/files/receipts';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextAreaField, TextField } from '@/components/ui/field';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { todayIn } from '@/core/shared/dates';
import { centsOf } from '@/core/shared/money';
import { numberText } from '@/core/shared/number';
import type { Prepared } from '@/lib/offline/photos';
import { type Equipment, type Failure, meterOf } from '../../../equipment';
import { PaymentFields } from '../../../payment-fields';
import { type Expense, Registered, useInvoice } from '../../../registered';

/** Ends a failure. Its cost is one expense. */
export function Repair({ id, failureId }: { id: string; failureId: string }) {
  const { status, data: one, reload } = useLoad<Equipment>(`/api/equipment/${id}`);
  const [done, setDone] = useState<{ expense: Expense }>();
  const invoice = useInvoice();
  const failure = one?.failures.find((each) => each.id === failureId);
  return (
    <Screen title="Marcar reparada" subtitle={one?.name} back={`/equipos/${id}`} needs="equipment.write">
      {done ? <Registered title="Falla reparada" id={id} expense={done.expense} isLost={invoice.isLost} /> : (
        <>
          {status === undefined && !one && <LoadingList label="Cargando la falla" />}
          {(status === 404 || (one && !failure)) && <Message title="Esta falla ya no está pendiente" detail="Vuelve al equipo para ver cómo está." />}
          {status !== undefined && status !== 404 && !one && <LoadProblem status={status} title="No pudimos cargar la falla" onRetry={reload} />}
          {one && failure && <Form one={one} failure={failure} onReload={reload} onDone={(expense, files) => { void invoice.keep(expense, files); setDone({ expense }); }} />}
        </>
      )}
    </Screen>
  );
}

type Props = { one: Equipment; failure: Failure; onReload: () => void; onDone: (expense: Expense, files: Prepared[]) => void };
function Form({ one, failure, onReload, onDone }: Props) {
  const { busy, problem, send } = useSend();
  const [today] = useState(() => todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone, new Date()));
  const [cost, setCost] = useState('');
  const [files, setFiles] = useState<Prepared[]>([]);
  const [wrong, setWrong] = useState<string>();
  const cents = centsOf(cost.trim() || '0');
  const { fields = {} } = problem ?? {};
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setWrong(cents === undefined ? 'Escribe el costo con números.' : undefined);
    if (cents === undefined) return;
    const said = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    const paid = cents > 0 && { payment_method: said.payment_method, has_invoice: Boolean(said.has_invoice), occurred_on: said.occurred_on };
    const saved = await send<{ expense: Expense }>('POST', `/api/equipment/${one.id}/failures/${failure.id}/resolve`, { resolution: said.resolution, total_cents: cents, meter_value: numberText(said.meter_value ?? ''), ...paid });
    if (saved) onDone(saved.expense, cents > 0 ? files : []);
  }
  return (
    <form className="cc-form" onSubmit={submit} noValidate>
      {problem && <Alert tone="error" action={problem.code === 'INVALID_TRANSITION' && <Button variant="tertiary" onClick={onReload}>Ver los datos actuales</Button>}>{problem.message}</Alert>}
      <p className="cc-card">{failure.description}</p>
      <TextAreaField label="Qué se reparó" name="resolution" rows={3} maxLength={500} error={fields.resolution} />
      <TextField label="Contador (opcional)" name="meter_value" inputMode="decimal" autoComplete="off" hint={`Marcaba ${meterOf(one.meter_value, one)}.`} error={fields.meter_value} />
      <TextField label="Costo con IVA" inputMode="decimal" autoComplete="off" value={cost} hint="Déjalo vacío si no costó nada." error={wrong ?? fields.total_cents} onChange={(event) => setCost(event.target.value)} />
      {(cents ?? 0) > 0 && (
        <>
          <PaymentFields error={fields.payment_method} />
          <TextField label="Fecha en que se pagó" type="date" name="occurred_on" max={today} defaultValue={today} error={fields.occurred_on} />
          <Receipts title="Foto de la factura" files={files} disabled={busy} onChange={setFiles} />
          <p className="cc-note">El costo se registra como gasto de la obra donde falló, si estaba en una.</p>
        </>
      )}
      <Button type="submit" busy={busy}>Guardar</Button>
    </form>
  );
}
