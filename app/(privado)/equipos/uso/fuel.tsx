'use client';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/field';
import { StatePanel } from '@/components/ui/states';
import { useSend } from '@/components/use-send';
import { todayIn } from '@/core/shared/dates';
import { centsOf } from '@/core/shared/money';
import { numberText } from '@/core/shared/number';
import { useIsWide } from '../../inventario/place-picker';
import { Actions, type Machine } from '../capture';
import { meterOf } from '../equipment';
import { PaymentFields } from '../payment-fields';
import { ProjectLine } from './project-line';

/** A load of fuel is one expense, with its limits: it needs a signal. */
export function Fuel({ machine, footer, back }: { machine: Machine; footer: HTMLElement | null; back: string }) {
  const isWide = useIsWide();
  const { isOffline } = useMember();
  const { busy, problem, send } = useSend();
  // The same while it is open: a lost answer does not register two expenses.
  const [id] = useState(() => crypto.randomUUID());
  const [today] = useState(() => todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone, new Date()));
  const [[projectId, lineId], setPlace] = useState<[string, string]>([machine.project_id ?? '', '']);
  const [wrong, setWrong] = useState<string>();
  const [isDone, setIsDone] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const said = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    const total_cents = centsOf(said.total ?? '');
    setWrong(total_cents ? undefined : 'Escribe cuánto pagaste.');
    if (!total_cents) return;
    const body = {
      id, type: 'fuel', liters: numberText(said.liters ?? ''), total_cents, payment_method: said.payment_method, has_invoice: Boolean(said.has_invoice), meter_value: numberText(said.meter_value ?? ''),
      occurred_on: said.occurred_on, project_id: projectId || null, budget_category_id: lineId || null,
    };
    if (await send('POST', `/api/equipment/${machine.id}/events`, body)) setIsDone(true);
  }
  if (isDone) {
    return (
      <StatePanel icon="check" title="Combustible registrado" detail="Quedó como un gasto de «Equipos y herramienta», con los límites de aprobación de siempre.">
        <Link className="cc-btn cc-btn--primary" href={`/equipos/${machine.id}`}>Volver al equipo</Link>
      </StatePanel>
    );
  }
  const { fields = {} } = problem ?? {};
  return (
    <form id="fuel" className="cc-form" onSubmit={submit} noValidate>
      {isOffline && <Alert tone="warning">El combustible se registra con señal. Para no olvidarlo, <Link href="/finanzas/gasto">guárdalo como gasto</Link>.</Alert>}
      {problem && <Alert tone="error">{problem.message}</Alert>}
      <ProjectLine projectId={projectId} lineId={lineId} error={fields.project_id} onChange={(project, line) => setPlace([project, line])} />
      <div className="cc-pair cc-pair--short cc-pair--top">
        <TextField label="Litros" name="liters" inputMode="decimal" autoComplete="off" error={fields.liters} />
        <TextField label="¿Cuánto pagaste?" name="total" inputMode="decimal" autoComplete="off" error={wrong ?? fields.total_cents} />
      </div>
      <TextField label="Contador (opcional)" name="meter_value" inputMode="decimal" autoComplete="off" hint={`Marcaba ${meterOf(machine.meter_value, machine)}.`} error={fields.meter_value} />
      <PaymentFields error={fields.payment_method} />
      <TextField label="Fecha" type="date" name="occurred_on" max={today} defaultValue={today} error={fields.occurred_on} />
      <Actions footer={footer} back={back}><Button type="submit" form="fuel" busy={busy} disabled={isOffline}>{isWide ? 'Registrar' : 'Guardar combustible'}</Button></Actions>
    </form>
  );
}
