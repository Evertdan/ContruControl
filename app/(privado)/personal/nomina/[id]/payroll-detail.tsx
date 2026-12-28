'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { permissions } from '@/core/shared/permissions';
import { ChoosePeriod } from '../choose-period';
import { money, type Payroll, spanOf, statuses, whereOf } from '../payroll';
import { Payslips } from './payslips';

/** A draft always shows the lists as they are now. Once closed, its amounts stay. */
export function PayrollDetail({ id }: { id: string }) {
  const { status, data: payroll, reload } = useLoad<Payroll>(`/api/payroll-periods/${id}`);
  const canWrite = Boolean(permissions['payroll.write'][useMember().organization.role]);
  const [isChanging, setIsChanging] = useState(false);
  return (
    <Screen title="Prenómina" subtitle={payroll && `${spanOf(payroll)} · ${whereOf(payroll)}`} back="/personal/nomina" needs="payroll.read">
      {status === undefined && <LoadingList label="Calculando la prenómina" />}
      {status === 404 && <Message title="No encontramos esta prenómina" detail="Vuelve a la lista para elegir otra." />}
      {status !== undefined && status !== 404 && !payroll && <LoadProblem status={status} title="No pudimos cargar la prenómina" onRetry={reload} />}
      {payroll && (
        <>
          <div className="cc-row">
            <Badge {...statuses[payroll.status]}>{statuses[payroll.status].label}</Badge>
            {canWrite && payroll.status === 'draft' && <Button variant="secondary" onClick={() => setIsChanging(true)}>Cambiar periodo</Button>}
          </div>
          <Summary payroll={payroll} />
          {payroll.employees.length === 0 ? <Message title="No hay días por pagar" detail="En estas fechas nadie tiene días sin pagar. Elige otras o pasa lista." /> : <Payslips payroll={payroll} />}
          <p className="cc-note">Es un control interno. No sustituye el recibo fiscal CFDI de nómina.</p>
          {isChanging && <ChoosePeriod period={payroll} onClose={() => setIsChanging(false)} onDone={() => { setIsChanging(false); reload(); }} />}
        </>
      )}
    </Screen>
  );
}

function Summary({ payroll: { employees, net_cents, status } }: { payroll: Payroll }) {
  const late = employees.filter(({ missing_days }) => missing_days.length > 0).length;
  const ready = employees.length - late;
  return (
    <>
      <section className="cc-card" aria-label="Total">
        <p className="cc-note">{status === 'cancelled' ? 'Se había calculado' : 'Total a pagar'}</p>
        <strong className="cc-amount">{money(net_cents)}</strong>
        <p className="cc-note">{late > 0 ? `${ready} de ${employees.length} personas con todos sus días` : employees.length === 1 ? '1 persona' : `${employees.length} personas`}</p>
      </section>
      {late > 0 && <Alert tone="warning" action={<Link className="cc-btn cc-btn--secondary" href="/personal/asistencia">Completar listas</Link>}>{late === 1 ? 'A 1 persona le falta' : `A ${late} personas les falta`} asistencia. Completa sus listas antes de cerrar.</Alert>}
    </>
  );
}
