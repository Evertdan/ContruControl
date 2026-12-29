'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { momentName } from '@/components/offline/describe';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { LoadingList, LoadProblem } from '@/components/ui/states';
import { permissions } from '@/core/shared/permissions';
import { ActiveProjects } from './active-projects';
import { Attention } from './attention';
import { Amounts, Team } from './figures';
import { type Span, useDashboard } from './use-dashboard';

const spans: [Span, string][] = [['month', 'Mes'], ['quarter', 'Trimestre'], ['year', 'Año']];

/** The business in ten seconds: the money of the period, what cannot wait and how the projects go. */
export function Start() {
  const { name, organization } = useMember();
  const [period, setPeriod] = useState<Span>('month');
  // Without a filter it is the one that the phone keeps for when there is no signal.
  const { shown, failed, reload } = useDashboard(period === 'month' ? {} : { period });
  const data = shown?.data;
  const updated = data && momentName(data.generated_at, new Date());
  return (
    <Screen title={name ? `Hola, ${name}` : 'Hola'} subtitle={[organization.name, updated && `Actualizado ${updated}`].filter(Boolean).join(' · ')}>
      {shown?.isSaved && <Alert tone="warning" action={<Button variant="secondary" onClick={reload}>Actualizar</Button>}>Estos datos son de {updated}. Pueden haber cambiado.</Alert>}
      {Boolean(permissions['income.read'][organization.role]) && (
        <div className="cc-pills" role="group" aria-label="Periodo">
          {spans.map(([value, label]) => <button key={value} type="button" className="cc-pill" aria-pressed={value === period} onClick={() => setPeriod(value)}>{label}</button>)}
        </div>
      )}
      {!data && !failed && <LoadingList label="Cargando tu resumen" />}
      {failed && <LoadProblem status={navigator.onLine ? 500 : 0} title="No pudimos cargar tu resumen" onRetry={reload} />}
      {data?.money && <Amounts money={data.money} today={data.today} />}
      {Boolean(permissions['quote.create'][organization.role]) && <Link className="cc-btn cc-btn--primary" href="/cotizaciones/nueva">Nueva cotización</Link>}
      {data && (
        <div className="cc-columns">
          <Attention attention={data.attention} today={data.today} />
          <ActiveProjects projects={data.projects} />
        </div>
      )}
      {data && <Team people={data.people} equipment={data.equipment} />}
    </Screen>
  );
}
