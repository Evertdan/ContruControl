'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { momentName } from '@/components/offline/describe';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { permissions } from '@/core/shared/permissions';
import { PhotoList } from '../../inventario/photos';
import { canWork, type Equipment, type Failure, failureTypes, type HourlyCost, meterOf, ownershipOf, perHour, placeOf, serviceOf, states } from '../equipment';
import { Assign } from './change';
import { History } from './history';
import { Manage } from './manage';

/** What a machine costs, when its service is due and what is wrong with it. */
export function EquipmentDetail({ id }: { id: string }) {
  const { organization: { role } } = useMember();
  const [canManage, canUse] = [Boolean(permissions['equipment.write'][role]), Boolean(permissions['equipment.use'][role])];
  const { status, data: one, reload } = useLoad<Equipment>(`/api/equipment/${id}`);
  const service = one && serviceOf(one);
  const canReport = canUse && one && !one.archived_at;
  const report = `/equipos/falla?equipo=${id}`;
  const actions = canReport && (
    <>
      <Link className="cc-btn cc-btn--secondary" href={report}>Reportar falla</Link>
      <Link className="cc-btn cc-btn--primary" href={`/equipos/uso?equipo=${id}`}><Icon name="add" />Registrar uso</Link>
    </>
  );
  return (
    <Screen title={one?.name ?? 'Equipo'} subtitle={one && `${ownershipOf(one)} · ${placeOf(one)}`} back="/equipos" needs="equipment.read" action={actions} footer={canReport && <Link className="cc-btn cc-btn--danger" href={report}><Icon name="warning" />Reportar falla</Link>}>
      {status === undefined && !one && <LoadingList label="Cargando el equipo" />}
      {status === 404 && <Message title="No encontramos este equipo" detail="Vuelve a la lista para elegir otro." />}
      {status !== undefined && status !== 404 && !one && <LoadProblem status={status} title="No pudimos cargar el equipo" onRetry={reload} />}
      {one && service && (
        <>
          {one.archived_at && <Alert tone="info">Este equipo está archivado. Su historial se conserva.</Alert>}
          {one.failures.map((failure) => <OpenFailure key={failure.id} failure={failure} repairHref={canManage ? `/equipos/${id}/falla/${failure.id}` : undefined} />)}
          <div className="cc-company">
            <div className="cc-stack">
              <section className="cc-card" aria-label="Datos">
                <Badge {...states[one.status]}>{states[one.status].label}</Badge>
                <dl className="cc-facts">
                  <div><dt>Contador</dt><dd>{meterOf(one.meter_value, one)}</dd></div>
                  <div><dt>Próximo servicio</dt><dd>A los {meterOf(one.next_maintenance_meter, one)}</dd></div>
                  <div><dt>Operador</dt><dd>{one.operator ?? 'Sin operador'}</dd></div>
                </dl>
                <p className={service.isDue ? 'cc-field__error' : 'cc-note'}>{service.text}</p>
              </section>
              {one.hourly_cost && <Cost cost={one.hourly_cost} />}
            </div>
            <div className="cc-company__main">
              {!one.archived_at && (canUse || canManage) && <Shortcuts equipment={one} canUse={canUse} canManage={canManage} onChange={reload} />}
              <History equipment={one} />
            </div>
          </div>
          {canManage && <Manage key={one.version} equipment={one} onChange={reload} />}
        </>
      )}
    </Screen>
  );
}

/** What is done most with a machine. A desktop already has «Registrar uso» beside the title. */
function Shortcuts({ equipment, canUse, canManage, onChange }: { equipment: Equipment; canUse: boolean; canManage: boolean; onChange: () => void }) {
  const [isAssigning, setIsAssigning] = useState(false);
  const work = `/equipos/uso?equipo=${equipment.id}`;
  return (
    <>
      <div className="cc-pair cc-pair--short">
        {canUse && (
          <>
            <div className="cc-only-phone"><Link className="cc-btn cc-btn--secondary" href={work}><Icon name="clock" />Uso</Link></div>
            <Link className="cc-btn cc-btn--secondary" href={`${work}&registro=combustible`}><Icon name="machine" />{equipment.kind === 'vehicle' ? 'Combustible' : 'Diésel'}</Link>
          </>
        )}
        {canManage && (
          <>
            <Link className="cc-btn cc-btn--secondary" href={`/equipos/${equipment.id}/servicio`}><Icon name="machine" />Servicio</Link>
            <Button variant="secondary" onClick={() => setIsAssigning(true)}><Icon name="building" />Asignar</Button>
          </>
        )}
      </div>
      {isAssigning && <Assign equipment={equipment} onClose={() => setIsAssigning(false)} onDone={() => { setIsAssigning(false); onChange(); }} />}
    </>
  );
}

function OpenFailure({ failure, repairHref }: { failure: Failure; repairHref: string | undefined }) {
  const isStopped = failure.severity === 'critical';
  return (
    <section className="cc-card cc-section" aria-label="Falla sin resolver">
      <Alert tone={isStopped ? 'error' : 'warning'}>{isStopped ? 'No se puede usar.' : failure.severity === 'medium' ? 'Úsalo con cuidado.' : 'Puede seguir trabajando.'}</Alert>
      <p>{failure.description}</p>
      <dl className="cc-facts">
        <div><dt>Tipo</dt><dd>{failureTypes[failure.failure_type] ?? 'Otra'}</dd></div>
        <div><dt>Puede usarse</dt><dd>{canWork[failure.severity]}</dd></div>
        <div><dt>Reportada</dt><dd>{[momentName(failure.reported_at, new Date()), failure.reported_by].filter(Boolean).join(' · ')}</dd></div>
      </dl>
      <PhotoList photos={failure.photos ?? []} label="la falla" />
      {repairHref && <Link className="cc-btn cc-btn--secondary" href={repairHref}>Marcar reparada</Link>}
    </section>
  );
}

/** Informative: only the uses that are registered are charged to a project. */
function Cost({ cost }: { cost: HourlyCost }) {
  return (
    <section className="cc-card cc-section" aria-labelledby="cost">
      <h2 id="cost">Costo por hora</h2>
      <dl className="cc-facts">
        <div><dt>Equipo</dt><dd>{perHour(cost.base_cents)}</dd></div>
        <div><dt>Operador</dt><dd>{perHour(cost.operator_cents)}</dd></div>
        <div><dt>Combustible</dt><dd>{perHour(cost.fuel_cents)}</dd></div>
        <div className="cc-facts__total"><dt>Total por hora</dt><dd>{perHour(cost.total_cents)}</dd></div>
      </dl>
      {cost.total_cents === null && <p className="cc-note">Faltan las horas de trabajo al mes para calcularlo.</p>}
    </section>
  );
}
