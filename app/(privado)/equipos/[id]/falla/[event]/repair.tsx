'use client';
import { useToday } from '@/components/navigation/today';
import { type FormEvent, useState } from 'react';
import { Receipts } from '@/components/files/receipts';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { momentName } from '@/components/offline/describe';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Sheet } from '@/components/ui/sheet';
import { TextAreaField, TextField } from '@/components/ui/field';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { centsOf } from '@/core/shared/money';
import { numberText } from '@/core/shared/number';
import { permissions } from '@/core/shared/permissions';
import type { Prepared } from '@/lib/offline/photos';
import { PhotoList } from '../../../../inventario/photos';
import { canWork, type Equipment, type Failure, failureTypes, meterOf } from '../../../equipment';
import { useOtherProject } from '../../../other-project';
import { PaymentFields } from '../../../payment-fields';
import { type Expense, Registered, useInvoice } from '../../../registered';

/** What happened to a machine, and from there, for who may, its repair. */
export function FailureDetail({ id, failureId }: { id: string; failureId: string }) {
  const { organization: { role } } = useMember();
  const { status, data: one, reload } = useLoad<Equipment>(`/api/equipment/${id}`);
  const [repairing, setRepairing] = useState<Failure>();
  const failure = one?.failures.find((each) => each.id === failureId);
  const button = failure && Boolean(permissions['equipment.write'][role]) && <Button onClick={() => setRepairing(failure)}><Icon name="check" />Marcar reparada</Button>;
  return (
    <Screen title="Detalle de falla" subtitle={one?.name} back={`/equipos/${id}`} needs="equipment.read" action={button} footer={button}>
      {status === undefined && !one && <LoadingList label="Cargando la falla" />}
      {(status === 404 || (one && !failure)) && <Message title="Esta falla ya no está pendiente" detail="Vuelve al equipo para ver cómo está." />}
      {status !== undefined && status !== 404 && !one && <LoadProblem status={status} title="No pudimos cargar la falla" onRetry={reload} />}
      {failure && (
        <div className="cc-form">
          <div><Badge tone="error" icon="warning">Sin resolver</Badge></div>
          <dl className="cc-card cc-facts">
            <div><dt>Tipo</dt><dd>{failureTypes[failure.failure_type] ?? 'Otra'}</dd></div>
            <div><dt>Puede usarse</dt><dd>{canWork[failure.severity]}</dd></div>
            <div><dt>Reportada</dt><dd>{momentName(failure.reported_at, new Date())}</dd></div>
          </dl>
          <section className="cc-card cc-section" aria-labelledby="happened">
            <h2 id="happened">Qué pasó</h2>
            <p>{failure.description}</p>
            <PhotoList photos={failure.photos ?? []} label="la falla" />
          </section>
        </div>
      )}
      {one && repairing && <RepairSheet one={one} failure={repairing} onClose={() => { setRepairing(undefined); reload(); }} />}
    </Screen>
  );
}

/** Ends a failure. Its cost is one expense. `onClose` also reads the machine again. */
export function RepairSheet({ one, failure, onClose }: { one: Equipment; failure: Failure; onClose: () => void }) {
  const { busy, problem, send, forget } = useSend();
  const [done, setDone] = useState<{ expense: Expense }>();
  const invoice = useInvoice();
  const today = useToday();
  const [cost, setCost] = useState('');
  const [files, setFiles] = useState<Prepared[]>([]);
  const [wrong, setWrong] = useState<string>();
  const cents = centsOf(cost.trim() || '0');
  const other = useOtherProject({ problem, forget }, (cents ?? 0) > 0);
  const { fields = {} } = problem ?? {};
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setWrong(cents === undefined ? 'Escribe el costo con números.' : undefined);
    if (!other.check() || cents === undefined) return;
    const said = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    const paid = cents > 0 && { payment_method: said.payment_method, has_invoice: Boolean(said.has_invoice), occurred_on: said.occurred_on };
    const saved = await send<{ expense: Expense }>('POST', `/api/equipment/${one.id}/failures/${failure.id}/resolve`, { resolution: said.resolution, total_cents: cents, meter_value: numberText(said.meter_value ?? ''), ...paid, ...other.said });
    if (!saved) return;
    void invoice.keep(saved.expense, cents > 0 ? files : []);
    setDone({ expense: saved.expense });
  }
  return (
    <Sheet open title="Marcar reparada" onClose={() => { if (!busy) onClose(); }}>
      {done ? (
        // Its way back may be the page that is already open: following it closes the panel.
        <div onClick={(event) => { if ((event.target as Element).closest('a')) onClose(); }}><Registered title="Falla reparada" id={one.id} expense={done.expense} isLost={invoice.isLost} /></div>
      ) : (
        <form className="cc-form" onSubmit={submit} noValidate>
          {problem && <Alert tone="error" action={problem.code === 'INVALID_TRANSITION' && !fields.project_id && <Button variant="tertiary" onClick={onClose}>Ver los datos actuales</Button>}>{problem.message}</Alert>}
          <TextAreaField label="Qué se reparó" name="resolution" rows={3} maxLength={500} error={fields.resolution} />
          <div className="cc-pair cc-pair--short cc-pair--top">
            <TextField label="Costo con IVA" inputMode="decimal" autoComplete="off" value={cost} hint="Déjalo vacío si no costó nada." error={wrong ?? fields.total_cents} onChange={(event) => setCost(event.target.value)} />
            <TextField label="Contador (opcional)" name="meter_value" inputMode="decimal" autoComplete="off" hint={`Marcaba ${meterOf(one.meter_value, one)}.`} error={fields.meter_value} />
          </div>
          {(cents ?? 0) > 0 && (
            <>
              {other.field}
              <PaymentFields error={fields.payment_method} />
              <TextField label="Fecha en que se pagó" type="date" name="occurred_on" max={today} defaultValue={today} error={fields.occurred_on} onChange={other.startAgain} />
              <Receipts title="Foto de la factura" files={files} disabled={busy} onChange={setFiles} />
              {!other.isNeeded && <Alert tone="info">El costo se registra como gasto de la obra donde falló, si estaba en una.</Alert>}
            </>
          )}
          <div className="cc-row">
            <Button variant="secondary" className="cc-desktop-action" disabled={busy} onClick={onClose}>Cancelar</Button>
            <Button type="submit" busy={busy}>Guardar</Button>
          </div>
        </form>
      )}
    </Sheet>
  );
}
