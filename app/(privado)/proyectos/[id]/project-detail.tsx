'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { daysBetween, formatDay, todayIn } from '@/core/shared/dates';
import { permissions } from '@/core/shared/permissions';
import { type ProjectStatus, StatusBadge } from '../project-status';
import { ChangeStatus, targetsOf } from './change-status';
import { People } from './people';
import { ProjectTabs } from './project-tabs';
import { Summary } from './summary';

export type Project = {
  id: string; version: number; status: ProjectStatus; status_reason: string | null; name: string; client_name: string; description: string | null; location: string; start_date: string; execution_days: number; payment_terms?: string | null;
};

/** `día 23 de 90`. A project can take longer than planned. */
function dayOf({ status, start_date, execution_days }: Project, today: string): string {
  const day = daysBetween(start_date, today) + 1;
  return status !== 'active' ? '' : day < 1 ? `empieza el ${formatDay(start_date)}` : `día ${day} de ${execution_days}`;
}

export function ProjectDetail({ id }: { id: string }) {
  const { organization } = useMember();
  const { status, data: project, reload } = useLoad<Project>(`/api/projects/${id}`);
  const [today] = useState(() => todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone, new Date()));
  const [isChanging, setIsChanging] = useState(false);
  const [notice, setNotice] = useState<string>();
  const isAdmin = organization.role === 'admin';
  const canChange = project && permissions['project.update'][organization.role] && targetsOf(project.status, isAdmin).length > 0;
  const facts = project && [['Ubicación', project.location], ['Inicio', formatDay(project.start_date)], ['Plazo', project.execution_days === 1 ? '1 día' : `${project.execution_days} días`], ['Descripción', project.description], ['Forma de pago', project.payment_terms]].filter(([, value]) => value);
  return (
    <Screen title={project?.name ?? 'Obra'} subtitle={project && [project.client_name, dayOf(project, today)].filter(Boolean).join(' · ')} back="/proyectos" needs="project.read">
      {status === undefined && <LoadingList label="Cargando la obra" />}
      {status === 404 && <Message title="No encontramos esta obra" detail="Puede que ya no estés asignado a ella. Vuelve a la lista para elegir otra." />}
      {status !== undefined && status !== 404 && !project && <LoadProblem status={status} title="No pudimos cargar esta obra" onRetry={reload} />}
      {project && (
        <>
          <ProjectTabs id={id} />
          <div className="cc-row"><StatusBadge status={project.status} />{project.status !== 'active' && project.status_reason && <p>{project.status_reason}</p>}{canChange && <Button variant="tertiary" onClick={() => { setNotice(undefined); setIsChanging(true); }}>Cambiar estado</Button>}<Link className="cc-btn cc-btn--tertiary" href={`/reportes/obra?obra=${id}`}>Reporte de obra</Link></div>
          {notice && <Alert tone="success">{notice}</Alert>}
          {isChanging && <ChangeStatus project={project} isAdmin={isAdmin} onClose={() => setIsChanging(false)} onDone={(text) => { setIsChanging(false); setNotice(text); reload(); }} />}
          {permissions['project.read_costs'][organization.role] && <Summary id={id} />}
          <section className="cc-card" aria-labelledby="about">
            <h2 id="about">Datos de la obra</h2>
            <dl className="cc-facts">{facts!.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
            {permissions['project.update'][organization.role] && <Link className="cc-btn cc-btn--tertiary" href={`/proyectos/${id}/editar`}>Editar datos</Link>}
          </section>
          <People id={id} />
        </>
      )}
    </Screen>
  );
}
