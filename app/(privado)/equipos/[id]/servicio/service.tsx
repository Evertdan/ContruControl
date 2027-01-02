'use client';
import { useToday } from '@/components/navigation/today';
import { type FormEvent, useState } from 'react';
import { Receipts } from '@/components/files/receipts';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextAreaField, TextField } from '@/components/ui/field';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { centsOf } from '@/core/shared/money';
import { numberText } from '@/core/shared/number';
import type { Prepared } from '@/lib/offline/photos';
import { type Equipment, meterOf } from '../../equipment';
import { Actions } from '../../capture';
import { useOtherProject } from '../../other-project';
import { PaymentFields } from '../../payment-fields';
import { type Expense, Registered, useInvoice } from '../../registered';

/** A service that is done: the next one is counted from here, and its cost is one expense. */
export function Service({ id }: { id: string }) {
  const { status, data: one, reload } = useLoad<Equipment>(`/api/equipment/${id}`);
  const [done, setDone] = useState<{ expense: Expense }>();
  const invoice = useInvoice();
  const [footer, setFooter] = useState<HTMLElement | null>(null);
  return (
    <Screen title="Registrar servicio" subtitle={one?.name} back={`/equipos/${id}`} needs="equipment.write" footer={<div className="cc-slot" ref={setFooter} />}>
      {done ? <Registered title="Servicio registrado" id={id} expense={done.expense} isLost={invoice.isLost} /> : (
        <>
          {status === undefined && !one && <LoadingList label="Cargando el equipo" />}
          {status === 404 && <Message title="No encontramos este equipo" detail="Vuelve a la lista para elegir otro." />}
          {status !== undefined && status !== 404 && !one && <LoadProblem status={status} title="No pudimos cargar el equipo" onRetry={reload} />}
          {one && <Form one={one} footer={footer} onDone={(expense, files) => { void invoice.keep(expense, files); setDone({ expense }); }} />}
        </>
      )}
    </Screen>
  );
}

function Form({ one, footer, onDone }: { one: Equipment; footer: HTMLElement | null; onDone: (expense: Expense, files: Prepared[]) => void }) {
  const { busy, problem, send, forget } = useSend();
  // The same while it is open: a lost answer does not register two services.
  const [id] = useState(() => crypto.randomUUID());
  const today = useToday();
  const [meter, setMeter] = useState(() => Number(one.meter_value).toLocaleString('es-MX'));
  const [cost, setCost] = useState('');
  const [files, setFiles] = useState<Prepared[]>([]);
  const [wrong, setWrong] = useState<string>();
  const cents = centsOf(cost.trim() || '0');
  const usual = Number(numberText(meter)) + Number(one.maintenance_interval);
  const other = useOtherProject({ problem, forget }, (cents ?? 0) > 0);
  const { fields = {} } = problem ?? {};
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setWrong(cents === undefined ? 'Escribe el costo con números.' : undefined);
    if (!other.check() || cents === undefined) return;
    const said = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    const paid = cents > 0 && { payment_method: said.payment_method, has_invoice: Boolean(said.has_invoice) };
    const saved = await send<{ expense: Expense }>('POST', `/api/equipment/${one.id}/events`, { id, type: 'maintenance', service_type: said.service_type, description: said.description, meter_value: numberText(meter), next_meter: numberText(said.next_meter ?? ''), occurred_on: said.occurred_on, total_cents: cents, ...paid, ...other.said });
    if (saved) onDone(saved.expense, cents > 0 ? files : []);
  }
  return (
    <form id="service" className="cc-form cc-record" onSubmit={submit} noValidate>
      {problem && <Alert tone="error">{problem.message}</Alert>}
      <fieldset className="cc-choices">
        <legend>Tipo</legend>
        <div className="cc-options cc-options--two">
          <label className="cc-choice"><input type="radio" name="service_type" value="preventive" defaultChecked />Preventivo</label>
          <label className="cc-choice"><input type="radio" name="service_type" value="repair" />Reparación</label>
        </div>
      </fieldset>
      <TextAreaField label="Qué se hizo" name="description" rows={3} maxLength={500} error={fields.description} />
      <div className="cc-pair cc-pair--short cc-pair--top">
        <TextField label="Contador" inputMode="decimal" autoComplete="off" value={meter} error={fields.meter_value} onChange={(event) => setMeter(event.target.value)} />
        <TextField label="Costo con IVA" inputMode="decimal" autoComplete="off" value={cost} hint="Déjalo vacío si no costó nada." error={wrong ?? fields.total_cents} onChange={(event) => setCost(event.target.value)} />
      </div>
      <TextField label={`Siguiente servicio a ${one.meter_unit === 'km' ? 'los' : 'las'}`} name="next_meter" inputMode="decimal" autoComplete="off" hint={Number.isNaN(usual) ? undefined : `Vacío: ${meterOf(usual, one)}.`} error={fields.next_meter} />
      {(cents ?? 0) > 0 && (
        <>
          {other.field}
          <PaymentFields error={fields.payment_method} />
          <Receipts title="Foto de la factura" files={files} disabled={busy} onChange={setFiles} />
        </>
      )}
      <TextField label="Fecha" type="date" name="occurred_on" max={today} defaultValue={today} error={fields.occurred_on} onChange={other.startAgain} />
      <Actions footer={footer} back={`/equipos/${one.id}`}><Button type="submit" form="service" busy={busy}>Guardar servicio</Button></Actions>
    </form>
  );
}
