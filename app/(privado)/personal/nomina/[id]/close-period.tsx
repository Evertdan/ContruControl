'use client';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { TextField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { useMember } from '@/components/navigation/member';
import { useSend } from '@/components/use-send';
import { formatDay } from '@/core/shared/dates';
import { centsOf } from '@/core/shared/money';
import { permissions } from '@/core/shared/permissions';
import { money, type Payroll, type Payslip } from '../payroll';

/** What was agreed to take from someone, when it is less than all, by their id. */
export type Agreed = Record<string, number>;
type Done = { onClose: () => void; onDone: () => void };

/** From here the days, advances and costs do not change. With days without a list it says which ones, and does not close. */
export function ClosePeriod({ payroll, agreed, onClose, onDone, onChanged }: Done & { payroll: Payroll; agreed: Agreed; onChanged: (message: string) => void }) {
  const { busy, problem, send } = useSend();
  const canAnswer = Boolean(permissions['organization.read'][useMember().organization.role]);
  const late = payroll.employees.filter(({ missing_days }) => missing_days.length > 0);
  if (late.length > 0) {
    return (
      <Sheet open title="Cerrar periodo" onClose={onClose}>
        <Alert tone="error">No se puede cerrar todavía. {late.length === 1 ? '1 persona tiene' : `${late.length} personas tienen`} días sin lista.</Alert>
        <ul className="cc-files">{late.map((one) => <li key={one.employee_id}><div className="cc-grow"><strong>{one.name}</strong><span className="cc-note cc-block">Falta la lista del {one.missing_days.map(formatDay).join(', ')}</span></div></li>)}</ul>
        <div className="cc-row">
          <Button variant="secondary" onClick={onClose}>Volver</Button>
          <Link className="cc-btn cc-btn--primary" href="/personal/asistencia">Completar listas</Link>
        </div>
      </Sheet>
    );
  }
  if (payroll.needs_rest_answer) {
    return (
      <Sheet open title="Cerrar periodo" onClose={onClose}>
        <Alert tone="error">No se puede cerrar todavía. Falta decir si el sueldo por día ya incluye el descanso. Lo contesta un Admin.</Alert>
        <div className="cc-row">
          <Button variant="secondary" onClick={onClose}>Volver</Button>
          {canAnswer && <Link className="cc-btn cc-btn--primary" href="/ajustes/jornada">Jornada y descanso</Link>}
        </div>
      </Sheet>
    );
  }
  async function close() {
    const deductions = Object.entries(agreed).map(([employee_id, amount_cents]) => ({ employee_id, amount_cents }));
    if (await send('POST', `/api/payroll-periods/${payroll.id}/close`, { version: payroll.version, net_cents: payroll.net_cents, seen: payroll.seen, deductions })) onDone();
  }
  return (
    <ConfirmDialog open danger={false} busy={busy} title="Cerrar periodo" confirm="Cerrar periodo" onClose={onClose} onConfirm={() => void close()}>
      {problem && <Alert tone="error" action={problem.code === 'INTERNAL' || !problem.code ? undefined : <Button variant="tertiary" onClick={() => onChanged(problem.message)}>Revisar</Button>}>{problem.message}</Alert>}
      <p>Se pagarán {money(payroll.net_cents)} a {payroll.employees.length === 1 ? '1 persona' : `${payroll.employees.length} personas`}. Después ya no cambian sus días ni sus descuentos.</p>
    </ConfirmDialog>
  );
}

/** Its days are free again for another period. Only while nobody signed or was paid. */
export function CancelPeriod({ payroll, onClose, onDone }: Done & { payroll: Payroll }) {
  const { busy, problem, send } = useSend();
  const cancel = async () => { if (await send('POST', `/api/payroll-periods/${payroll.id}/cancel`, { version: payroll.version })) onDone(); };
  return (
    <ConfirmDialog open busy={busy} title="Cancelar periodo" confirm="Cancelar periodo" onClose={onClose} onConfirm={() => void cancel()}>
      {problem && <Alert tone="error">{problem.message}</Alert>}
      <p>{payroll.status === 'draft' ? 'Esta prenómina se descarta. Las listas no cambian.' : 'Sus días quedan libres para pagarse en otro periodo, y los adelantos vuelven a quedar por descontar.'}</p>
    </ConfirmDialog>
  );
}

/** Takes less of the advances now. The rest stays for the next pay. `slip` comes as it was calculated. */
export function Deduct({ slip, value, onClose, onAgree }: { slip: Payslip; value: number; onClose: () => void; onAgree: (cents: number) => void }) {
  const most = slip.pay!.deductions_cents;
  const [wrong, setWrong] = useState<string>();
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cents = centsOf(String(new FormData(event.currentTarget).get('amount')));
    if (cents === undefined || cents > most) return setWrong(`Escribe un importe de $0.00 a ${money(most)}.`);
    onAgree(cents);
  }
  return (
    <Sheet open title={`Descontar a ${slip.name}`} onClose={onClose}>
      <form className="cc-form" onSubmit={submit} noValidate>
        <p>Lo que no descuentes ahora queda para su siguiente pago.</p>
        <TextField label="Descontar de sus adelantos" name="amount" inputMode="decimal" autoComplete="off" defaultValue={money(value).replace('$', '')} hint={`Hasta ${money(most)}.`} error={wrong} />
        <div className="cc-row">
          <Button variant="secondary" onClick={onClose}>Volver</Button>
          <Button type="submit">Aplicar</Button>
        </div>
      </form>
    </Sheet>
  );
}
