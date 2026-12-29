'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { workerStatuses } from '@/core/people/domain/worker';
import { formatPhone } from '@/core/shared/contact';
import { formatDay } from '@/core/shared/dates';
import { formatMxn } from '@/core/shared/money';
import { permissions } from '@/core/shared/permissions';
import { statusLook, type Worker, workOf } from '../worker';
import { Advances } from './advances';
import { Owed } from './owed';
import { Payslips } from './payslips';
import { PeriodSummary } from './period-summary';
import { ChangeStatus, Terminate } from './status-sheets';

const money = (cents: number) => formatMxn(BigInt(cents));

/** What the server let this role see of the worker. */
function factsOf(worker: Worker): [string, string][] {
  const facts: [string, string][] = [
    ['Jornada', `${worker.work_hours} horas, más ${worker.lunch_hours} de comida`],
    ['Personal', worker.kind === 'site' ? 'De obra' : 'De oficina'],
    ['Obra', worker.projects.map(({ name }) => name).join(', ') || 'Sin obra'],
  ];
  if (worker.daily_wage_cents !== undefined) facts.unshift(['Sueldo por día', money(worker.daily_wage_cents)], ['Hora extra', worker.overtime_rate_cents ? money(worker.overtime_rate_cents) : 'No se paga']);
  if (worker.phone) facts.push(['Teléfono', formatPhone(worker.phone)]);
  return facts;
}

export function WorkerDetail({ id }: { id: string }) {
  const { role } = useMember().organization;
  const { status, data: worker, reload } = useLoad<Worker>(`/api/employees/${id}`);
  const canWrite = Boolean(permissions['worker.write'][role]);
  const seesPay = Boolean(permissions['payroll.read'][role]);
  const { busy, problem, send } = useSend();
  const [open, setOpen] = useState<'status' | 'terminate' | 'advance'>();
  const [turn, setTurn] = useState(0); // another number reads again what is owed
  const close = () => setOpen(undefined);
  const done = () => { close(); reload(); };
  const comeBack = async () => { if (await send('POST', `/api/employees/${id}/status`, { status: 'active' })) reload(); };
  const hasLeft = worker?.status === 'terminated';
  const edit = canWrite && <Link className="cc-btn cc-btn--primary" href={`/personal/${id}/editar`}>Editar</Link>;
  const canAdvance = worker && !hasLeft && seesPay && Boolean(permissions['payroll.write'][role]);
  const actions = <>{canAdvance && <Button variant="secondary" onClick={() => setOpen('advance')}><Icon name="wallet" />Registrar adelanto</Button>}{edit}</>;
  return (
    <Screen title={worker?.name ?? 'Trabajador'} subtitle={worker && workOf(worker)} back="/personal" needs="worker.read" action={actions}>
      {problem && <Alert tone="error">{problem.message}</Alert>}
      {status === undefined && <LoadingList label="Cargando al trabajador" />}
      {status === 404 && <Message title="No encontramos a este trabajador" detail="Vuelve a la lista para elegir otro." />}
      {status !== undefined && status !== 404 && !worker && <LoadProblem status={status} title="No pudimos cargar a este trabajador" onRetry={reload} />}
      {worker && hasLeft && <Alert tone="info" action={canWrite && <Button variant="tertiary" busy={busy} onClick={() => void comeBack()}>Reingresar</Button>}>Trabajó hasta el {formatDay(worker.terminated_on!)}. Su historial y recibos se conservan. Al reingresar, asígnale una obra.</Alert>}
      {worker && !hasLeft && <div className="cc-row"><Badge {...statusLook[worker.status]}>{workerStatuses[worker.status]}</Badge></div>}
      {worker && (
        <div className="cc-columns">
          <section className="cc-card" aria-labelledby="facts">
            <h2 id="facts">Datos</h2>
            <dl className="cc-facts">{factsOf(worker).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
          </section>
          {permissions['attendance.read'][role] && <PeriodSummary id={id} />}
          {seesPay && <Owed key={turn} id={id} />}
        </div>
      )}
      {worker && seesPay && <Payslips id={id} />}
      {worker && seesPay && <Advances worker={worker} canGive={!hasLeft} isGiving={open === 'advance'} onGive={(wants) => setOpen(wants ? 'advance' : undefined)} onChange={() => setTurn(turn + 1)} />}
      {worker && <Link className="cc-btn cc-btn--secondary" href={`/personal/${id}/asistencia`}>Ver su asistencia</Link>}
      {worker && canWrite && (
        <div className="cc-row">
          <div className="cc-only-phone">{edit}</div>
          {!hasLeft && <Button variant="secondary" onClick={() => setOpen('status')}>Cambiar estado</Button>}
          {!hasLeft && <Button variant="tertiary" onClick={() => setOpen('terminate')}>Dar de baja</Button>}
        </div>
      )}
      {worker && open === 'status' && <ChangeStatus worker={worker} onDone={done} onClose={close} />}
      {worker && open === 'terminate' && <Terminate worker={worker} seesPay={seesPay} onDone={done} onClose={close} />}
    </Screen>
  );
}
