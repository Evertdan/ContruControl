'use client';
import { type FormEvent, useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { TextAreaField, TextField } from '@/components/ui/field';
import { LoadMore } from '@/components/ui/load-more';
import { LoadProblem } from '@/components/ui/states';
import { Sheet } from '@/components/ui/sheet';
import { useList } from '@/components/use-list';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { paymentMethods } from '@/core/finance/domain/expense';
import { formatDay, todayIn } from '@/core/shared/dates';
import { centsOf, formatMxn } from '@/core/shared/money';
import { permissions } from '@/core/shared/permissions';

type Advance = { id: string; version: number; amount_cents: number; recovered_cents: number; given_on: string; payment_method: 'cash' | 'transfer'; notes: string | null; cancelled_at: string | null; cancel_reason: string | null };
const money = (cents: number) => formatMxn(BigInt(cents));
const stateOf = ({ amount_cents, recovered_cents, cancelled_at }: Advance) => {
  if (cancelled_at) return <Badge tone="neutral" icon="close">Cancelado</Badge>;
  if (recovered_cents === amount_cents) return <Badge tone="success" icon="check">Descontado</Badge>;
  return <Badge tone="warning" icon="clock">{recovered_cents > 0 ? `Falta descontar ${money(amount_cents - recovered_cents)}` : 'Por descontar'}</Badge>;
};

type Props = { worker: { id: string; name: string }; /** Nobody would pay who already left. */ canGive: boolean; isGiving: boolean; onGive: (wants: boolean) => void; onChange: () => void };
/** The money given before the pay. Only for who sees the payroll. */
export function Advances({ worker, canGive, isGiving, onGive, onChange }: Props) {
  const { rows, status, reload, next } = useList<Advance>('/api/salary-advances', { employee_id: worker.id, state: 'all' });
  const [open, setOpen] = useState<Advance>();
  const canWrite = Boolean(permissions['payroll.write'][useMember().organization.role]);
  const close = () => { setOpen(undefined); onGive(false); };
  const done = () => { close(); reload(); onChange(); };
  return (
    <section className="cc-card cc-section" aria-labelledby="advances">
      <h2 id="advances">Adelantos</h2>
      {status !== undefined && !rows && <LoadProblem status={status} title="No pudimos cargar sus adelantos" onRetry={reload} />}
      {rows?.length === 0 && <p className="cc-note">No ha recibido adelantos.</p>}
      {rows && rows.length > 0 && (
        <ul className="cc-files">
          {rows.map((one) => (
            <li key={one.id}>
              <div className="cc-grow">
                <strong>{money(one.amount_cents)}</strong> {stateOf(one)}
                <span className="cc-note cc-block">{[formatDay(one.given_on), paymentMethods[one.payment_method], one.notes, one.cancel_reason].filter(Boolean).join(' · ')}</span>
              </div>
              {canWrite && !one.cancelled_at && one.recovered_cents === 0 && <Button variant="tertiary" aria-label={`Cancelar el adelanto de ${money(one.amount_cents)} del ${formatDay(one.given_on)}`} onClick={() => setOpen(one)}>Cancelar</Button>}
            </li>
          ))}
        </ul>
      )}
      <LoadMore {...next} />
      {canWrite && canGive && <div className="cc-only-phone"><Button variant="secondary" onClick={() => onGive(true)}>Registrar adelanto</Button></div>}
      {isGiving && <GiveAdvance worker={worker} onDone={done} onClose={close} />}
      {open && <CancelAdvance advance={open} onDone={done} onClose={close} />}
    </section>
  );
}

function GiveAdvance({ worker, onDone, onClose }: { worker: Props['worker']; onDone: () => void; onClose: () => void }) {
  const { busy, problem, send } = useSend();
  const earned = useLoad<{ earned_cents: number }>(`/api/salary-advances?employee_id=${worker.id}&state=open&limit=1`).data?.earned_cents;
  const [today] = useState(() => todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone, new Date()));
  // The same while it is open: a lost answer does not take the money out twice.
  const [id] = useState(() => crypto.randomUUID());
  const [wrong, setWrong] = useState<string>();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const amount = centsOf(String(form.get('amount')));
    setWrong(amount ? undefined : 'Escribe cuánto le diste.');
    if (amount && await send('POST', '/api/salary-advances', { id, employee_id: worker.id, amount_cents: amount, given_on: form.get('given_on'), payment_method: form.get('payment_method'), notes: form.get('notes') || null })) onDone();
  }
  const { fields = {}, message } = problem ?? {};
  return (
    <Sheet open side title="Registrar adelanto" onClose={() => { if (!busy) onClose(); }}>
      <form className="cc-form" onSubmit={submit} noValidate>
        {message && !fields.amount_cents && !fields.given_on && !fields.notes && <Alert tone="error">{fields.employee_id ?? message}</Alert>}
        <p>{worker.name}. {earned !== undefined && `Lleva ganado ${money(earned)} en días sin pagar. `}Se descuenta de su próxima prenómina.</p>
        <TextField label="Importe" name="amount" inputMode="decimal" autoComplete="off" error={wrong ?? fields.amount_cents} />
        <TextField label="Fecha" name="given_on" type="date" max={today} defaultValue={today} error={fields.given_on} />
        <fieldset className="cc-choices">
          <legend>¿Cómo se lo diste?</legend>
          <div className="cc-options">{(['cash', 'transfer'] as const).map((one) => <label key={one} className="cc-choice"><input type="radio" name="payment_method" value={one} defaultChecked={one === 'cash'} />{paymentMethods[one]}</label>)}</div>
        </fieldset>
        <TextField label="Nota (opcional)" name="notes" maxLength={500} error={fields.notes} />
        <div className="cc-row">
          <Button variant="secondary" disabled={busy} onClick={onClose}>Volver</Button>
          <Button type="submit" busy={busy}>Registrar</Button>
        </div>
      </form>
    </Sheet>
  );
}

function CancelAdvance({ advance, onDone, onClose }: { advance: Advance; onDone: () => void; onClose: () => void }) {
  const { busy, problem, send } = useSend();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!busy && await send('POST', `/api/salary-advances/${advance.id}/cancel`, { version: advance.version, reason: new FormData(event.currentTarget).get('reason') })) onDone();
  }
  return (
    <Sheet open title="Cancelar adelanto" onClose={() => { if (!busy) onClose(); }}>
      <form className="cc-form" onSubmit={submit} noValidate>
        {problem && !problem.fields.reason && <Alert tone="error">{problem.message}</Alert>}
        <p>Se cancela también la salida de {money(advance.amount_cents)}. Si el importe estaba mal, registra otro adelanto después.</p>
        <TextAreaField label="Motivo" name="reason" maxLength={500} error={problem?.fields.reason} />
        <div className="cc-row">
          <Button variant="secondary" disabled={busy} onClick={onClose}>Volver</Button>
          <Button type="submit" variant="danger" busy={busy}>Cancelar adelanto</Button>
        </div>
      </form>
    </Sheet>
  );
}
