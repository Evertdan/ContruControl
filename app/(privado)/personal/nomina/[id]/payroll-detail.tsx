'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { ExportList } from '@/components/files/export-list';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { LoadingList, LoadProblem, Message, StatePanel } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { sundayNotice } from '@/core/people/domain/labor-warnings';
import { withDeduction } from '@/core/people/domain/payroll';
import { beforeTaxes } from '@/core/shared/legends';
import { permissions } from '@/core/shared/permissions';
import { ChoosePeriod } from '../choose-period';
import { money, type Payroll, type Payslip, spanOf, statuses, whereOf } from '../payroll';
import { type Agreed, CancelPeriod, ClosePeriod, Deduct } from './close-period';
import { Payslips } from './payslips';

/** Someone from whom something would be taken, as it was calculated. */
const agreeable = ({ employees }: Payroll, { employee_id }: Payslip) => (employees.find((one) => one.employee_id === employee_id)?.pay?.deductions_cents ?? 0) > 0;
function withAgreed(payroll: Payroll, agreed: Agreed): Payroll {
  const employees = payroll.employees.map((one) => ({ ...one, pay: one.pay && withDeduction(one.pay, agreed[one.employee_id] ?? Infinity) }));
  return { ...payroll, employees, net_cents: employees.reduce((all, { pay }) => all + (pay?.net_cents ?? 0), 0) };
}

/** What the file has: as in it, whoever has a day without a list adds nothing yet. */
function exported({ employees }: Payroll) {
  const ready = employees.filter(({ missing_days }) => missing_days.length === 0);
  const late = employees.length - ready.length;
  const total = money(ready.reduce((all, { pay }) => all + (pay?.net_cents ?? 0), 0));
  return `${employees.length === 1 ? '1 persona' : `${employees.length} personas`}, ${total}.${late > 0 ? ` ${late === 1 ? '1 saldrá como incompleta' : `${late} saldrán como incompletas`}.` : ''}`;
}

/** A draft always shows the lists as they are now. Once closed, its amounts stay. */
export function PayrollDetail({ id }: { id: string }) {
  const { status, data: payroll, reload } = useLoad<Payroll>(`/api/payroll-periods/${id}`);
  const { role } = useMember().organization;
  const canWrite = Boolean(permissions['payroll.write'][role]);
  const [isChanging, setIsChanging] = useState(false);
  const [open, setOpen] = useState<'close' | 'cancel' | Payslip>();
  const [agreed, setAgreed] = useState<Agreed>({});
  const [notice, setNotice] = useState<string>();
  const [hasClosed, setHasClosed] = useState(false); // just now, on this screen
  const shown = payroll && payroll.status === 'draft' ? withAgreed(payroll, agreed) : payroll;
  const canClose = canWrite && payroll?.status === 'draft' && payroll.employees.length > 0;
  const hasStarted = payroll?.employees.some(({ signed_at, paid_at }) => signed_at || paid_at);
  const isLate = payroll?.status === 'draft' && payroll.employees.some(({ missing_days }) => missing_days.length > 0);
  const closeButton = (variant: 'primary' | 'secondary' = 'primary') => canClose && <Button variant={variant} onClick={() => { setNotice(undefined); setOpen('close'); }}>Cerrar periodo</Button>;
  const exporting = payroll && payroll.employees.length > 0 && <ExportList type="payroll" title="Prenómina" filters={{ period_id: id }} summary={exported(payroll)} />;
  const complete = isLate && <Link className="cc-btn cc-btn--primary" href="/personal/asistencia">Completar asistencia</Link>;
  const done = () => { setOpen(undefined); setAgreed({}); reload(); };
  const unsigned = canWrite && payroll?.status === 'closed' ? payroll.employees.find((one) => one.id && !one.signed_at && !one.paid_at) : undefined;
  const sign = (variant: 'primary' | 'tertiary') => unsigned && <Link className={`cc-btn cc-btn--${variant}`} href={`/personal/nomina/recibo/${unsigned.id}`}>Firmar recibos</Link>;
  const isDone = hasClosed && payroll?.status === 'closed';
  return (
    <Screen title="Prenómina" subtitle={payroll && `${spanOf(payroll)} · ${whereOf(payroll)}`} back="/personal/nomina" needs="payroll.read" footer={closeButton() || undefined} action={exporting && <>{exporting}{complete}</>}>
      {status === undefined && <LoadingList label="Calculando la prenómina" />}
      {status === 404 && <Message title="No encontramos esta prenómina" detail="Vuelve a la lista para elegir otra." />}
      {status !== undefined && status !== 404 && !payroll && <LoadProblem status={status} title="No pudimos cargar la prenómina" onRetry={reload} />}
      {isDone && (
        <StatePanel icon="check" tone="success" title="Periodo cerrado" detail="Ya puedes pagar y recoger firmas.">
          {sign('primary')}
          <Link className="cc-btn cc-btn--secondary" href="/personal">Volver a Personal</Link>
        </StatePanel>
      )}
      {payroll && !isDone && (
        <>
          <div className="cc-row">
            <Badge {...statuses[payroll.status]}>{statuses[payroll.status].label}</Badge>
            {canWrite && payroll.status === 'draft' && <Button variant="secondary" onClick={() => setIsChanging(true)}>Cambiar periodo</Button>}
            {canWrite && (payroll.status === 'draft' || (payroll.status === 'closed' && !hasStarted)) && <Button variant="tertiary" onClick={() => setOpen('cancel')}>Cancelar periodo</Button>}
            {exporting && <div className="cc-only-phone">{exporting}</div>}
          </div>
          {notice && <Alert tone="warning">{notice}</Alert>}
          {payroll.status === 'closed' && <Alert tone="info" action={sign('tertiary') || undefined}>{hasStarted ? 'Ya hay recibos firmados. Si falta corregir algo, haz el ajuste en el siguiente periodo.' : 'Periodo cerrado. Ya puedes pagar y recoger firmas.'}</Alert>}
          <Summary payroll={shown!} />
          {payroll.needs_rest_answer && <Alert tone="warning" action={permissions['organization.read'][role] && <Link className="cc-btn cc-btn--secondary" href="/ajustes/jornada">Jornada y descanso</Link>}>Falta decir si el sueldo por día ya incluye el descanso. Si no lo incluye, el total sube.</Alert>}
          {payroll.employees.some(({ sundays }) => sundays) && <Alert tone="warning">{sundayNotice}</Alert>}
          {payroll.employees.length === 0 ? <Message title="No hay días por pagar" detail="En estas fechas nadie tiene días sin pagar. Elige otras o pasa lista." /> : <Payslips payroll={shown!} canDeduct={(one) => canClose && agreeable(payroll, one)} onDeduct={(one) => setOpen(payroll.employees.find(({ employee_id }) => employee_id === one.employee_id))} />}
          <p className="cc-note">{beforeTaxes}</p>
          {canClose && <div className="cc-only-desktop"><div className="cc-row">{closeButton(isLate ? 'secondary' : 'primary')}</div></div>}
          {isChanging && <ChoosePeriod period={payroll} onClose={() => setIsChanging(false)} onDone={() => { setIsChanging(false); done(); }} />}
          {open === 'close' && <ClosePeriod payroll={shown!} agreed={agreed} onClose={() => setOpen(undefined)} onDone={() => { setHasClosed(true); done(); }} onChanged={(message) => { setNotice(message); done(); }} />}
          {open === 'cancel' && <CancelPeriod payroll={payroll} onClose={() => setOpen(undefined)} onDone={done} />}
          {typeof open === 'object' && <Deduct slip={open} value={agreed[open.employee_id] ?? open.pay!.deductions_cents} onClose={() => setOpen(undefined)} onAgree={(cents) => { setAgreed({ ...agreed, [open.employee_id]: cents }); setOpen(undefined); }} />}
        </>
      )}
    </Screen>
  );
}

function Summary({ payroll: { employees, net_cents, status } }: { payroll: Payroll }) {
  const late = employees.filter(({ missing_days }) => missing_days.length > 0).length;
  const ready = employees.length - late;
  const label = status === 'cancelled' ? 'Se había calculado' : 'Total a pagar';
  const counted = late > 0 ? `${ready} de ${employees.length} personas con todos sus días` : employees.length === 1 ? '1 persona' : `${employees.length} personas`;
  return (
    <>
      {/* A phone shows it on the dark card. */}
      <section className="cc-card cc-hero cc-only-phone" aria-label="Total">
        <div>
          <span className="cc-note cc-block">{label}</span>
          <strong className="cc-flow__total cc-block">{money(net_cents)}</strong>
          <span className="cc-note cc-block">{counted}</span>
        </div>
      </section>
      <div className="cc-only-desktop">
        <section className="cc-card" aria-label="Total">
          <p className="cc-note">{label}</p>
          <strong className="cc-amount">{money(net_cents)}</strong>
          <p className="cc-note">{counted}</p>
        </section>
      </div>
      {late > 0 && <Alert tone="warning" action={<div className="cc-only-phone"><Link className="cc-btn cc-btn--secondary" href="/personal/asistencia">Completar listas</Link></div>}>{late === 1 ? 'A 1 persona le falta' : `A ${late} personas les falta`} asistencia. Completa sus listas antes de cerrar.</Alert>}
    </>
  );
}
