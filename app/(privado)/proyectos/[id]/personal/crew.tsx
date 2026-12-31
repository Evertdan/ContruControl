'use client';
import { useToday } from '@/components/navigation/today';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/sheet';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { type DayFraction, holidays } from '@/core/people/domain/attendance';
import { workerStatuses, type WorkerStatus } from '@/core/people/domain/worker';
import { formatMxn } from '@/core/shared/money';
import { permissions } from '@/core/shared/permissions';
import { ProjectTabs } from '../project-tabs';
import { useProjectHeader } from '../use-project-header';

type Worker = { id: string; name: string; category: string; status: WorkerStatus; days: number; daily_wage_cents?: number; paid_cents?: number };
type CrewOf = { version: number; employees: Worker[]; /** Only for whoever can assign them. */ available?: Worker[] };
type Today = { employees: { employee_id: string; saved: { day_fraction: DayFraction; is_holiday?: boolean } | null }[] };

const attendance = <Link className="cc-btn cc-btn--secondary" href="/personal/asistencia">Asistencia</Link>;

/** The people of a project and who came today. */
export function Crew({ id }: { id: string }) {
  const { role } = useMember().organization;
  const today = useToday();
  const { name, place, changeStatus, change } = useProjectHeader(id);
  const { status, data: crew, reload } = useLoad<CrewOf>(`/api/projects/${id}/employees`);
  const list = useLoad<Today>(`/api/attendance?project_id=${id}&date=${today}`).data;
  const [isEditing, setIsEditing] = useState(false);
  const marks = new Map(list?.employees.map(({ employee_id, saved }) => [employee_id, saved]));
  const listed = crew?.employees.filter((one) => marks.get(one.id)) ?? [];
  const off = listed.filter((one) => marks.get(one.id)!.day_fraction === '0');
  const absent = off.filter((one) => !marks.get(one.id)!.is_holiday);
  const todayOf = (one: Worker) => {
    const mark = marks.get(one.id);
    if (!mark) return <Badge tone="neutral" icon="clock">Sin lista</Badge>;
    if (mark.is_holiday) return <Badge tone={mark.day_fraction === '0' ? 'info' : 'success'} icon="check">{holidays[mark.day_fraction]}</Badge>;
    const fraction = mark.day_fraction;
    return fraction === '0' ? <Badge tone="error" icon="warning">Falta</Badge> : <Badge tone="success" icon="check">{fraction === '1' ? 'En obra' : 'Medio día'}</Badge>;
  };
  return (
    <Screen title={name ?? 'Obra'} subtitle={place} back={`/proyectos/${id}`} needs="worker.read" action={<>{changeStatus}{attendance}</>}>
      <ProjectTabs id={id} />
      {change}
      {status === undefined && <LoadingList label="Cargando al personal de la obra" />}
      {status === 404 && <Message title="No encontramos esta obra" detail="Vuelve a la lista para elegir otra." />}
      {status !== undefined && status !== 404 && !crew && <LoadProblem status={status} title="No pudimos cargar al personal" onRetry={reload} />}
      {listed.length > 0 && <Alert tone="info">Hoy: {listed.length - off.length} de {crew!.employees.length} en obra.{absent.length > 0 && ` ${absent.length === 1 ? 'Falta' : 'Faltan'} ${absent.map(({ name }) => name).join(', ')}.`}</Alert>}
      {crew && (
        <div className="cc-row">
          {permissions['attendance.write'][role] && <Link className="cc-btn cc-btn--primary" href="/personal/lista">Pasar lista</Link>}
          <div className="cc-only-phone">{attendance}</div>
          {crew.available && <Button variant="secondary" onClick={() => setIsEditing(true)}>Cambiar personal</Button>}
        </div>
      )}
      {crew?.employees.length === 0 && <Message title="Nadie está asignado todavía" detail={crew.available ? 'Asigna a tus trabajadores para pasar lista en esta obra.' : 'Pide a tu gerente que asigne a los trabajadores.'} />}
      {crew && crew.employees.length > 0 && (
        <section className="cc-card">
          <DataTable
            caption="Asignados" rows={crew.employees} rowKey={(one) => one.id} empty={null}
            columns={[
              { key: 'name', header: 'Nombre', cell: (one) => <Link href={`/personal/${one.id}`}>{one.name}</Link> },
              { key: 'category', header: 'Puesto', cell: (one) => one.category },
              ...(permissions['worker.read_wage'][role] ? [{ key: 'wage', header: 'Sueldo por día', numeric: true, cell: (one: Worker) => formatMxn(BigInt(one.daily_wage_cents ?? 0)) }] : []),
              { key: 'days', header: 'Días aquí', numeric: true, cell: (one) => one.days },
              ...(crew.employees[0]!.paid_cents !== undefined ? [{ key: 'paid', header: 'Total pagado', numeric: true, cell: (one: Worker) => formatMxn(BigInt(one.paid_cents!)) }] : []),
              ...(list ? [{ key: 'today', header: 'Hoy', cell: todayOf }] : []),
            ]}
          />
        </section>
      )}
      {isEditing && crew?.available && <Edit key={crew.version} id={id} crew={crew} onReload={reload} onClose={() => setIsEditing(false)} onDone={() => { setIsEditing(false); reload(); }} />}
    </Screen>
  );
}

function Edit({ id, crew, onReload, onClose, onDone }: { id: string; crew: CrewOf; onReload: () => void; onClose: () => void; onDone: () => void }) {
  const { busy, problem, send } = useSend();
  const assigned = new Set(crew.employees.map((one) => one.id));
  const everybody = [...crew.employees, ...crew.available!];
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (await send('PUT', `/api/projects/${id}/employees`, { version: crew.version, employees: new FormData(event.currentTarget).getAll('worker') })) onDone();
  }
  return (
    <Sheet open title="Personal de la obra" onClose={() => { if (!busy) onClose(); }}>
      <form className="cc-form" onSubmit={submit}>
        {problem && <Alert tone="error" action={problem.code === 'VERSION_CONFLICT' && <Button variant="tertiary" onClick={onReload}>Ver los datos actuales</Button>}>{problem.fields.employees ?? problem.message}</Alert>}
        {everybody.length === 0 ? <Message title="Aún no tienes personal" detail="Agrega trabajadores en Personal para asignarlos." /> : (
          <fieldset className="cc-choices">
            <legend>¿Quién trabaja en ella?</legend>
            {everybody.map((one) => (
              <label key={one.id} className="cc-choice"><input type="checkbox" name="worker" value={one.id} defaultChecked={assigned.has(one.id)} /><span>{one.name}<span className="cc-note cc-block">{one.category}{one.status !== 'active' && ` · ${workerStatuses[one.status].toLowerCase()}`}</span></span></label>
            ))}
          </fieldset>
        )}
        <p className="cc-note">A quien quitas ya no se le pasa lista aquí. Los días que trabajó se conservan.</p>
        <Button type="submit" busy={busy} disabled={everybody.length === 0}>Guardar</Button>
      </form>
    </Sheet>
  );
}
