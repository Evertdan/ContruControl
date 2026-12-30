'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField } from '@/components/ui/field';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { type Column, DataTable } from '@/components/ui/table';
import { useLoad } from '@/components/use-load';
import type { DayFraction } from '@/core/people/domain/attendance';
import { addDays, todayIn } from '@/core/shared/dates';
import { permissions } from '@/core/shared/permissions';
import { CorrectDay } from './correct-day';
import { dayName, extraOf, fractions, isSunday, mondayOf, spanName } from './days';

type Day = { date: string; day_fraction: DayFraction; overtime_hours: string; is_paid: boolean };
type Row = { employee_id: string; name: string; category: string; days: Day[]; missing: string[] };
type Projects = { data: { id: string; name: string }[] };

export function Week() {
  const { role } = useMember().organization;
  const [today] = useState(() => todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone, new Date()));
  const [from, setFrom] = useState(() => mondayOf(today));
  const [asked, setAsked] = useState<string>();
  const projects = useLoad<Projects>('/api/projects?status=active&limit=100');
  const projectId = asked ?? projects.data?.data[0]?.id;
  const project = projects.data?.data.find(({ id }) => id === projectId);
  const payroll = Boolean(permissions['payroll.read'][role]) && <Link className="cc-btn cc-btn--primary" href="/personal/nomina">Prenómina</Link>;
  return (
    <Screen title="Asistencia" subtitle={project && `${project.name} · ${spanName(from, addDays(from, 5))}`} back="/personal" needs="attendance.read" action={payroll || undefined}>
      {projects.status === undefined && <LoadingList label="Cargando tus obras" />}
      {projects.status !== undefined && !projects.data && <LoadProblem status={projects.status} title="No pudimos cargar tus obras" onRetry={projects.reload} />}
      {projects.data?.data.length === 0 && <Message title="No tienes obras activas" detail="La asistencia se consulta por obra." />}
      {projectId && (
        <>
          <div className="cc-row">
            <SelectField label="Obra" value={projectId} onChange={(event) => setAsked(event.target.value)}>
              {projects.data!.data.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
            </SelectField>
            <Button variant="secondary" onClick={() => setFrom(addDays(from, -7))}>Semana anterior</Button>
            <Button variant="secondary" disabled={addDays(from, 7) > today} onClick={() => setFrom(addDays(from, 7))}>Semana siguiente</Button>
          </div>
          {payroll && <div className="cc-only-phone">{payroll}</div>}
          <Days projectId={projectId} from={from} today={today} canWrite={Boolean(permissions['attendance.write'][role])} />
        </>
      )}
    </Screen>
  );
}

type Correcting = { employee_id: string; name: string; date: string };
function Days({ projectId, from, today, canWrite }: { projectId: string; from: string; today: string; canWrite: boolean }) {
  const { status, data: week, reload } = useLoad<{ days: string[]; employees: Row[] }>(`/api/attendance?project_id=${projectId}&from=${from}&to=${addDays(from, 6)}`);
  const [correcting, setCorrecting] = useState<Correcting>();
  if (!week) return status === undefined ? <LoadingList label="Cargando la semana" /> : <LoadProblem status={status} title="No pudimos cargar la asistencia" onRetry={reload} />;
  if (week.employees.length === 0) return <Message title="Nadie trabajó aquí esa semana" detail="Asigna personal a la obra para pasar lista." />;
  // Nobody works on Sunday, unless somebody did.
  const shown = week.days.filter((day) => !isSunday(day) || week.employees.some(({ days }) => days.some(({ date }) => date === day)));
  const cell = ({ employee_id, name, days, missing }: Row, date: string) => {
    const one = days.find((day) => day.date === date);
    const text = one ? `${fractions[one.day_fraction].label}${extraOf(one.overtime_hours)}` : missing.includes(date) ? 'Sin lista' : '';
    if (!text) return <span className="cc-note" aria-label="Sin asistencia">–</span>;
    const tone = one ? fractions[one.day_fraction].tone : 'neutral';
    if (!canWrite || one?.is_paid || date > today) return <span className={`cc-day__mark cc-tone--${tone}`}>{text}</span>;
    return <button type="button" className={`cc-day__mark cc-tone--${tone}`} aria-label={`${name}, ${dayName(date)}: ${text}. Corregir`} onClick={() => setCorrecting({ employee_id, name, date })}>{text}</button>;
  };
  const late = week.employees.filter(({ missing }) => missing.length > 0);
  const lateDays = [...new Set(late.flatMap(({ missing }) => missing))].sort();
  return (
    <>
      <section className="cc-card">
        <DataTable
          caption="Semana" rows={week.employees} rowKey={(one) => one.employee_id} empty={null}
          columns={[{ key: 'name', header: 'Nombre', cell: (one: Row) => <Link href={`/personal/${one.employee_id}/asistencia`}>{one.name}</Link> }, ...shown.map((date): Column<Row> => ({ key: date, header: dayName(date), cell: (one) => cell(one, date) }))]}
        />
      </section>
      {late.length > 0 && <Alert tone="warning">{late.length === 1 ? 'A 1 persona le falta' : `A ${late.length} personas les falta`} la lista de {lateDays.map(dayName).join(', ')}. Sin ella no se cierra la prenómina.</Alert>}
      {late.length === 0 && addDays(from, 5) < today && <Alert tone="success">Semana completa.</Alert>}
      {canWrite && <p className="cc-note">Toca un día para corregirlo. Un día ya pagado no cambia.</p>}
      {correcting && <CorrectDay projectId={projectId} {...correcting} isPast={correcting.date < today} onClose={() => setCorrecting(undefined)} onDone={() => { setCorrecting(undefined); reload(); }} />}
    </>
  );
}
