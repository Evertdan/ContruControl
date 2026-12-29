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
import { type Equipment, meterOf } from '../../equipment';
import { PaymentFields } from '../../payment-fields';
import { type Expense, Registered, useInvoice } from '../../registered';

/** A service that is done: the next one is counted from here, and its cost is one expense. */
export function Service({ id }: { id: string }) {
  const { status, data: one, reload } = useLoad<Equipment>(`/api/equipment/${id}`);
  const [done, setDone] = useState<{ expense: Expense }>();
  const invoice = useInvoice();
  return (
    <Screen title="Registrar servicio" subtitle={one?.name} back={`/equipos/${id}`} needs="equipment.write">
      {done ? <Registered title="Servicio registrado" id={id} expense={done.expense} isLost={invoice.isLost} /> : (
        <>
          {status === undefined && !one && <LoadingList label="Cargando el equipo" />}
          {status === 404 && <Message title="No encontramos este equipo" detail="Vuelve a la lista para elegir otro." />}
          {status !== undefined && status !== 404 && !one && <LoadProblem status={status} title="No pudimos cargar el equipo" onRetry={reload} />}
          {one && <Form one={one} onDone={(expense, files) => { void invoice.keep(expense, files); setDone({ expense }); }} />}
        </>
      )}
    </Screen>
  );
}

function Form({ one, onDone }: { one: Equipment; onDone: (expense: Expense, files: Prepared[]) => void }) {
  const { busy, problem, send } = useSend();
  // The same while it is open: a lost answer does not register two services.
  const [id] = useState(() => crypto.randomUUID());
  const [today] = useState(() => todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone, new Date()));
  const [meter, setMeter] = useState(one.meter_value);
  const [cost, setCost] = useState('');
  const [files, setFiles] = useState<Prepared[]>([]);
  const [wrong, setWrong] = useState<string>();
  const cents = centsOf(cost.trim() || '0');
  const usual = Number(numberText(meter)) + Number(one.maintenance_interval);
  const { fields = {} } = problem ?? {};
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setWrong(cents === undefined ? 'Escribe el costo con números.' : undefined);
    if (cents === undefined) return;
    const said = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    const paid = cents > 0 && { payment_method: said.payment_method, has_invoice: Boolean(said.has_invoice) };
    const saved = await send<{ expense: Expense }>('POST', `/api/equipment/${one.id}/events`, { id, type: 'maintenance', service_type: said.service_type, description: said.description, meter_value: numberText(meter), next_meter: numberText(said.next_meter ?? ''), occurred_on: said.occurred_on, total_cents: cents, ...paid });
    if (saved) onDone(saved.expense, cents > 0 ? files : []);
  }
  return (
    <form className="cc-form" onSubmit={submit} noValidate>
      {problem && <Alert tone="error">{problem.message}</Alert>}
      <fieldset className="cc-choices">
        <legend>Tipo</legend>
        <div className="cc-options">
          <label className="cc-choice"><input type="radio" name="service_type" value="preventive" defaultChecked />Preventivo</label>
          <label className="cc-choice"><input type="radio" name="service_type" value="repair" />Reparación</label>
        </div>
      </fieldset>
      <TextAreaField label="Qué se hizo" name="description" rows={3} maxLength={500} error={fields.description} />
      <div className="cc-pair">
        <TextField label="Contador" inputMode="decimal" autoComplete="off" value={meter} error={fields.meter_value} onChange={(event) => setMeter(event.target.value)} />
        <TextField label={`Siguiente servicio a ${one.meter_unit === 'km' ? 'los' : 'las'}`} name="next_meter" inputMode="decimal" autoComplete="off" hint={Number.isNaN(usual) ? undefined : `Vacío: ${meterOf(usual, one)}.`} error={fields.next_meter} />
      </div>
      <TextField label="Fecha" type="date" name="occurred_on" max={today} defaultValue={today} error={fields.occurred_on} />
      <TextField label="Costo con IVA" inputMode="decimal" autoComplete="off" value={cost} hint="Déjalo vacío si no costó nada." error={wrong ?? fields.total_cents} onChange={(event) => setCost(event.target.value)} />
      {(cents ?? 0) > 0 && (
        <>
          <PaymentFields error={fields.payment_method} />
          <Receipts title="Foto de la factura" files={files} disabled={busy} onChange={setFiles} />
        </>
      )}
      <Button type="submit" busy={busy}>Guardar servicio</Button>
    </form>
  );
}
