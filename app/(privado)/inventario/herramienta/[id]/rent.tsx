'use client';
import { type FormEvent, useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { useSend } from '@/components/use-send';
import { todayIn } from '@/core/shared/dates';
import { centsOf } from '@/core/shared/money';
import { permissions } from '@/core/shared/permissions';
import type { StepProps } from './actions';

const periods = [['day', 'Día', 'día'], ['week', 'Semana', 'semana'], ['month', 'Mes', 'mes']] as const;

/** Rents a piece. The total is what both agreed: nothing says how to charge a part of a week or of a month. */
export function Rent({ tool, onClose, onDone }: StepProps) {
  const { busy, problem, send } = useSend();
  const [id] = useState(() => crypto.randomUUID());
  const [today] = useState(() => todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone, new Date()));
  const canCollect = permissions['income.create'][useMember().organization.role] === 'organization';
  const [period, setPeriod] = useState<(typeof periods)[number][0]>('week');
  const [wrong, setWrong] = useState<Record<string, string>>({});
  const errors = { ...problem?.fields, ...wrong };
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { renter_name, rate, total, starts_on, expected_return_on, due_date, has_invoice } = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    const [rate_cents, total_cents] = [centsOf(rate ?? ''), centsOf(total ?? '')];
    const missing = { ...(!rate_cents && { rate_cents: 'Escribe el precio.' }), ...(!total_cents && { total_cents: 'Escribe cuánto te pagará en total.' }) };
    setWrong(missing);
    if (Object.keys(missing).length > 0) return;
    if (await send('POST', `/api/assets/${tool.id}/rentals`, { id, version: tool.version, renter_name, rate_period: period, rate_cents, starts_on, expected_return_on, due_date, total_cents, has_invoice: Boolean(has_invoice) })) onDone();
  }
  const isOld = problem?.code === 'VERSION_CONFLICT' || problem?.code === 'INVALID_TRANSITION';
  return (
    <Sheet open title={`Rentar ${tool.name}`} onClose={() => { if (!busy) onClose(); }}>
      <form className="cc-form cc-rent" onSubmit={submit} noValidate>
        {problem && <Alert tone="error" action={isOld && <Button variant="tertiary" onClick={onDone}>Ver los datos actuales</Button>}>{problem.message}</Alert>}
        <TextField label="Rentada a" name="renter_name" maxLength={200} autoComplete="off" error={errors.renter_name} />
        <fieldset className="cc-choices">
          <legend>Cobro por</legend>
          <div className="cc-options cc-options--three">{periods.map(([value, label]) => <label key={value} className="cc-choice"><input type="radio" name="rate_period" checked={period === value} onChange={() => setPeriod(value)} />{label}</label>)}</div>
        </fieldset>
        <TextField label={`Precio por ${periods.find(([value]) => value === period)![2]}`} name="rate" inputMode="decimal" autoComplete="off" error={errors.rate_cents} />
        <div className="cc-pair cc-pair--short cc-pair--top">
          <TextField label="Sale" type="date" name="starts_on" max={today} defaultValue={today} error={errors.starts_on} />
          <TextField label="Regresa" type="date" name="expected_return_on" min={today} error={errors.expected_return_on} />
        </div>
        <TextField label="Total acordado" name="total" inputMode="decimal" autoComplete="off" hint="Lo que te pagará por todo el tiempo, con IVA si lleva factura." error={errors.total_cents} />
        <TextField label="Fecha en que pagará" type="date" name="due_date" defaultValue={today} error={errors.due_date} />
        <label className="cc-check"><input type="checkbox" name="has_invoice" />Lleva factura</label>
        <p className="cc-note">Se crea su cuenta por cobrar. {canCollect ? 'Si ya te pagó, regístralo en ella.' : 'Si ya te pagó, pide a Contabilidad que lo registre.'}</p>
        <div className="cc-row">
          <Button variant="secondary" disabled={busy} onClick={onClose}>Cancelar</Button>
          <Button type="submit" busy={busy}>Registrar renta</Button>
        </div>
      </form>
    </Sheet>
  );
}
