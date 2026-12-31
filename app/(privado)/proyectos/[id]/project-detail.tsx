'use client';
import { useToday } from '@/components/navigation/today';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { formatDay } from '@/core/shared/dates';
import { permissions } from '@/core/shared/permissions';
import type { TaxKind } from '@/core/shared/tax-kind';
import { LicenceTip } from '../../cotizaciones/nueva/tax-kind-fields';
import { type ProjectStatus, StatusBadge } from '../project-status';
import { ChangeStatus, targetsOf } from './change-status';
import { People } from './people';
import { ProjectTabs } from './project-tabs';
import { Sections } from './sections';
import { Summary } from './summary';
import { dayOf, useIsDesktop } from './use-project-header';

export type Project = {
  id: string; version: number; status: ProjectStatus; status_reason: string | null; name: string; client_name: string; description: string | null; location: string; start_date: string; execution_days: number; payment_terms?: string | null; /** Not for a resident. */ tax_kind?: TaxKind;
};

export function ProjectDetail({ id }: { id: string }) {
  const { organization } = useMember();
  const { status, data: project, reload } = useLoad<Project>(`/api/projects/${id}`);
  const today = useToday();
  const isDesktop = useIsDesktop();
  const [isChanging, setIsChanging] = useState(false);
  const [notice, setNotice] = useState<string>();
  const isAdmin = organization.role === 'admin';
  const canChange = project && permissions['project.update'][organization.role] && targetsOf(project.status, isAdmin).length > 0;
  // The same states as in the tabs of expenses and estimates.
  const canSpend = Boolean(permissions['expense.create'][organization.role]) && project !== undefined && project.status !== 'cancelled';
  const canEstimate = Boolean(permissions['estimate.create'][organization.role]) && project?.status === 'active';
  const canBudget = Boolean(permissions['budget.update'][organization.role]) && project !== undefined;
  const estimate = `/estimaciones/nueva?obra=${id}`;
  const actions = (canBudget || canEstimate) && (
    <>
      {canBudget && <Link className="cc-btn cc-btn--secondary" href={`/proyectos/${id}/presupuesto/editar`}>Editar presupuesto</Link>}
      {canEstimate && <Link className="cc-btn cc-btn--primary" href={estimate}><Icon name="add" />Nueva estimación</Link>}
    </>
  );
  const days = project && (project.execution_days === 1 ? '1 día' : `${project.execution_days} días`);
  const facts = project && [['Ubicación', project.location], ['Inicio', formatDay(project.start_date)], ['Plazo', days], ['Descripción', project.description], ['Forma de pago', project.payment_terms]].filter(([, value]) => value);
  const subtitle = project && (isDesktop
    ? [project.client_name, project.location, `${project.start_date > today ? 'Empieza' : 'Inició'} el ${formatDay(project.start_date)}`, days]
    : [project.client_name, dayOf(project, today)]).filter(Boolean).join(' · ');
  const below = project && (
    <>
      {(canSpend || canEstimate) && (
        <div className="cc-only-phone">
          <div className="cc-row cc-row--fill">
            {canSpend && <Link className="cc-btn cc-btn--secondary" href={`/finanzas/gasto?obra=${id}`}><Icon name="add" />Gasto</Link>}
            {canEstimate && <Link className="cc-btn cc-btn--secondary" href={estimate}><Icon name="add" />Estimación</Link>}
          </div>
        </div>
      )}
      {!isDesktop && <Sections id={id} />}
    </>
  );
  return (
    <Screen title={project?.name ?? 'Obra'} subtitle={subtitle} back="/proyectos" needs="project.read" action={actions}>
      {status === undefined && <LoadingList label="Cargando la obra" />}
      {status === 404 && <Message title="No encontramos esta obra" detail="Puede que ya no estés asignado a ella. Vuelve a la lista para elegir otra." />}
      {status !== undefined && status !== 404 && !project && <LoadProblem status={status} title="No pudimos cargar esta obra" onRetry={reload} />}
      {project && (
        <>
          <ProjectTabs id={id} />
          {(isDesktop || project.status !== 'active') && <div className="cc-row cc-project-state"><StatusBadge status={project.status} />{project.status !== 'active' && project.status_reason && <p>{project.status_reason}</p>}</div>}
          {/* eslint-disable-next-line @next/next/no-img-element -- a drawing of the app needs no optimization */}
          {!isDesktop && <img className="cc-drawing cc-drawing--wide" src="/ilustraciones/casa.svg" alt="" />}
          {notice && <Alert tone="success">{notice}</Alert>}
          {isChanging && <ChangeStatus project={project} isAdmin={isAdmin} onClose={() => setIsChanging(false)} onDone={(text) => { setIsChanging(false); setNotice(text); reload(); }} />}
          {permissions['project.read_costs'][organization.role] ? <Summary id={id}>{below}</Summary> : below}
          <section className="cc-card cc-section" aria-labelledby="about">
            <h2 id="about">Datos de la obra</h2>
            <dl className="cc-facts">{facts!.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
            {project.tax_kind === 'exempt' && <LicenceTip />}
            <div className="cc-row">
              {permissions['project.update'][organization.role] && <Link className="cc-btn cc-btn--tertiary" href={`/proyectos/${id}/editar`}>Editar datos</Link>}
              {canChange && <Button variant="tertiary" onClick={() => { setNotice(undefined); setIsChanging(true); }}>Cambiar estado</Button>}
              {isDesktop && <Link className="cc-btn cc-btn--tertiary" href={`/reportes/obra?obra=${id}`}>Reporte de obra</Link>}
            </div>
          </section>
          <People id={id} />
        </>
      )}
    </Screen>
  );
}
