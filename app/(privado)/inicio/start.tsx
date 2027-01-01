'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { useToday } from '@/components/navigation/today';
import { momentName } from '@/components/offline/describe';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { LoadingList, LoadProblem } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { permissions } from '@/core/shared/permissions';
import { useIsDesktop } from '../proyectos/[id]/use-project-header';
import { PostponedCharge } from '../ajustes/plan/postponed-charge';
import { ActiveProjects } from './active-projects';
import { Attention } from './attention';
import { Amounts, FlowNote, summaryTitle, Team } from './figures';
import { PullToRefresh } from './pull-to-refresh';
import { Recent } from './recent';
import { SiteDays } from './site-days';
import { ToApprove } from './to-approve';
import { type Span, useDashboard } from './use-dashboard';

const spans: [Span, string][] = [['month', 'Mes'], ['quarter', 'Trimestre'], ['year', 'Año']];

/** A resident starts with the day of the work, and the rest, with the business. */
export function Start() {
  const { organization: { role } } = useMember();
  return role === 'resident' ? <SiteStart /> : <OfficeStart />;
}

/** What the phone knows opens without waiting. What the server adds comes after it. */
function SiteStart() {
  const { name, organization } = useMember();
  const { shown, reload, turn, answered } = useDashboard({});
  return (
    <Screen title={name ? `Hola, ${name}` : 'Hola'} subtitle={organization.name}>
      <PullToRefresh turn={turn} answered={answered} onPull={reload} />
      <SiteDays />
      {shown && shown.data.attention.items.length > 0 && <Attention attention={shown.data.attention} today={shown.data.today} />}
    </Screen>
  );
}

/** The business in ten seconds: the money of the period, what cannot wait and how the projects go. */
function OfficeStart() {
  const { name, organization } = useMember();
  const [period, setPeriod] = useState<Span>('month');
  const [projectId, setProjectId] = useState('');
  const isDesktop = useIsDesktop();
  const today = useToday();
  const projects = useLoad<{ data: { id: string; name: string }[] }>('/api/projects?status=active&limit=100').data?.data ?? [];
  // Without a filter it is the one that the phone keeps for when there is no signal.
  const { shown, failed, reload, turn, answered } = useDashboard({ ...(period !== 'month' && { period }), ...(projectId && { project_id: projectId }) });
  const data = shown?.data;
  const updated = data && momentName(data.generated_at, new Date());
  const canQuote = Boolean(permissions['quote.create'][organization.role]);
  const quote = canQuote && <Link className="cc-btn cc-btn--primary" href="/cotizaciones/nueva">{isDesktop && <Icon name="add" />}Nueva cotización</Link>;
  const report = Boolean(permissions['project.read_costs'][organization.role]) && <Link className="cc-btn cc-btn--secondary" href="/reportes">Descargar reporte</Link>;
  const filters = (
    <>
      {Boolean(permissions['income.read'][organization.role]) && (
        <div className="cc-pills" role="group" aria-label="Periodo">
          {spans.map(([value, label]) => <button key={value} type="button" className="cc-pill" aria-pressed={value === period} onClick={() => setPeriod(value)}>{label}</button>)}
        </div>
      )}
      {projects.length > 1 && (
        <SelectField label="Obra" value={projectId} onChange={(event) => setProjectId(event.target.value)}>
          <option value="">Todas las obras</option>
          {projects.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
        </SelectField>
      )}
    </>
  );
  // A desktop names the period, the phone greets and says whose it is.
  const heading = isDesktop
    ? { title: summaryTitle(period, data?.money?.current.from ?? data?.today ?? today) }
    : { title: name ? `Hola, ${name}` : 'Hola', subtitle: [organization.name, updated && `Actualizado ${updated}`].filter(Boolean).join(' · ') };
  const attention = data && <Attention attention={data.attention} today={data.today} className={isDesktop ? 'cc-home__attention' : undefined} />;
  const active = data && <ActiveProjects projects={data.projects} isDesktop={isDesktop} />;
  return (
    <Screen {...heading} action={<>{report}{quote}</>}>
      <PullToRefresh turn={turn} answered={answered} onPull={reload} />
      {shown?.isSaved && <Alert tone="warning" action={<Button variant="secondary" onClick={reload}>Actualizar</Button>}>Estos datos son de {updated}. Pueden haber cambiado.</Alert>}
      <PostponedCharge charge={data?.postponed_charge} />
      {!isDesktop && filters}
      {!data && !failed && <LoadingList label="Cargando tu resumen" />}
      {failed && <LoadProblem status={navigator.onLine ? 500 : 0} title="No pudimos cargar tu resumen" onRetry={reload} />}
      {data?.money && <Amounts money={data.money} today={data.today} span={isDesktop ? period : undefined} />}
      {quote && <div className="cc-only-phone">{quote}</div>}
      {isDesktop && <div className="cc-home__tools">{data?.money ? <FlowNote /> : <span />}<div className="cc-row">{filters}</div></div>}
      {data && (isDesktop ? <div className="cc-home__top">{active}{attention}</div> : <div className="cc-columns">{attention}{active}</div>)}
      {data && !shown.isSaved && <ToApprove items={data.attention.items} onDecide={reload} />}
      {data && <Team people={data.people} equipment={data.equipment} />}
      <Recent key={projectId} projectId={projectId} />
    </Screen>
  );
}
