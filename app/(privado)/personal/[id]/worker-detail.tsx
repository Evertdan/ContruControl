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
import { Figures } from './figures';
import { Owed, useBalance } from './owed';
import { Payslips } from './payslips';
import { PeriodSummary, usePeriod } from './period-summary';
import { ChangeStatus, Terminate } from './status-sheets';

const money = (cents: number) => formatMxn(BigInt(cents));

/** What the server let this role see of the pay: the desktop says it above, with the other figures. */
const payOf = ({ daily_wage_cents, overtime_rate_cents }: Worker): [string, string][] =>
  daily_wage_cents === undefined ? [] : [['Sueldo por día', money(daily_wage_cents)], ['Hora extra', overtime_rate_cents ? money(overtime_rate_cents) : 'No se paga']];

function factsOf(worker: Worker): [string, string][] {
  const facts: [string, string][] = [
    ['Jornada', `${worker.work_hours} horas, más ${worker.lunch_hours} de comida`],
    ['Personal', worker.kind === 'site' ? 'De obra' : 'De oficina'],
    ['Obra', worker.projects.map(({ name }) => name).join(', ') || 'Sin obra'],
  ];
  if (worker.phone) facts.push(['Teléfono', formatPhone(worker.phone)]);
  return facts;
}

const Facts = ({ rows }: { rows: [string, string][] }) => <dl className="cc-facts">{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;

type Shown = { worker: Worker; period: ReturnType<typeof usePeriod>; balance?: ReturnType<typeof useBalance> };
/** The figures, the data and what the phone says in cards. */
function Overview({ worker, period, balance }: Shown) {
  const { role } = useMember().organization;
  const seesDays = Boolean(permissions['attendance.read'][role]);
  const pay = payOf(worker);
  return (
    <>
      {seesDays && <Figures worker={worker} period={period} balance={balance} />}
      <div className="cc-columns">
        <section className="cc-card cc-section" aria-labelledby="facts">
          <h2 id="facts">Datos</h2>
          {pay.length > 0 && <div className="cc-only-phone"><Facts rows={pay} /></div>}
          <Facts rows={factsOf(worker)} />
        </section>
        {seesDays && <PeriodSummary period={period} />}
        {balance && <Owed balance={balance} />}
      </div>
    </>
  );
}

/** Only who sees the payroll asks for what is owed, and the figures and the card share the answer. */
function PaidOverview(props: Omit<Shown, 'balance'>) {
  return <Overview {...props} balance={useBalance(props.worker.id)} />;
}

export function WorkerDetail({ id }: { id: string }) {
  const { role } = useMember().organization;
  const { status, data: worker, reload } = useLoad<Worker>(`/api/employees/${id}`);
  const canWrite = Boolean(permissions['worker.write'][role]);
  const seesPay = Boolean(permissions['payroll.read'][role]);
  const { busy, problem, send } = useSend();
  const period = usePeriod(id);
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
      {worker && (seesPay ? <PaidOverview key={turn} worker={worker} period={period} /> : <Overview worker={worker} period={period} />)}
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
