'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { momentName } from '@/components/offline/describe';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField } from '@/components/ui/field';
import { LoadingList, LoadProblem } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { permissions } from '@/core/shared/permissions';
import { ActiveProjects } from './active-projects';
import { Attention } from './attention';
import { Amounts, Team } from './figures';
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
  const projects = useLoad<{ data: { id: string; name: string }[] }>('/api/projects?status=active&limit=100').data?.data ?? [];
  // Without a filter it is the one that the phone keeps for when there is no signal.
  const { shown, failed, reload, turn, answered } = useDashboard({ ...(period !== 'month' && { period }), ...(projectId && { project_id: projectId }) });
  const data = shown?.data;
  const updated = data && momentName(data.generated_at, new Date());
  const quote = Boolean(permissions['quote.create'][organization.role]) && <Link className="cc-btn cc-btn--primary" href="/cotizaciones/nueva">Nueva cotización</Link>;
  const report = Boolean(permissions['project.read_costs'][organization.role]) && <Link className="cc-btn cc-btn--secondary" href="/reportes">Descargar reporte</Link>;
  return (
    <Screen title={name ? `Hola, ${name}` : 'Hola'} subtitle={[organization.name, updated && `Actualizado ${updated}`].filter(Boolean).join(' · ')} action={<>{report}{quote}</>}>
      <PullToRefresh turn={turn} answered={answered} onPull={reload} />
      {shown?.isSaved && <Alert tone="warning" action={<Button variant="secondary" onClick={reload}>Actualizar</Button>}>Estos datos son de {updated}. Pueden haber cambiado.</Alert>}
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
      {!data && !failed && <LoadingList label="Cargando tu resumen" />}
      {failed && <LoadProblem status={navigator.onLine ? 500 : 0} title="No pudimos cargar tu resumen" onRetry={reload} />}
      {data?.money && <Amounts money={data.money} today={data.today} />}
      {quote && <div className="cc-only-phone">{quote}</div>}
      {data && (
        <div className="cc-columns">
          <Attention attention={data.attention} today={data.today} />
          <ActiveProjects projects={data.projects} />
        </div>
      )}
      {data && !shown.isSaved && <ToApprove items={data.attention.items} onDecide={reload} />}
      {data && <Team people={data.people} equipment={data.equipment} />}
      <Recent key={projectId} projectId={projectId} />
    </Screen>
  );
}
