'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { useToday } from '@/components/navigation/today';
import { momentName } from '@/components/offline/describe';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { permissions } from '@/core/shared/permissions';
import { money } from '../../finanzas/movement-status';
import { PhotoList } from '../../inventario/photos';
import { type Equipment, type Failure, failureTypes, type HourlyCost, meterOf, ownershipOf, perHour, placeOf, serviceOf, states } from '../equipment';
import { Assign } from './change';
import { RepairSheet } from './falla/[event]/repair';
import { History } from './history';
import { Manage } from './manage';
import { Cover, Photos } from './photos';

/** What a machine costs, when its service is due and what is wrong with it. */
export function EquipmentDetail({ id }: { id: string }) {
  const { organization: { role, project_ids } } = useMember();
  const canManage = Boolean(permissions['equipment.write'][role]);
  const { status, data: one, reload } = useLoad<Equipment>(`/api/equipment/${id}`);
  // A manager sees every machine, and uses those of their projects.
  const reach = permissions['equipment.use'][role];
  const canUse = Boolean(one && (reach === 'organization' || (reach && one.project_id && project_ids.includes(one.project_id))));
  const canReport = canUse && one && !one.archived_at;
  const report = `/equipos/falla?equipo=${id}`;
  const [repairing, setRepairing] = useState<Failure>();
  // With several open failures each one is repaired from its own page: a single button would not say which.
  const only = canManage && one?.failures.length === 1 ? one.failures[0] : undefined;
  const repair = only && <Button onClick={() => setRepairing(only)}><Icon name="check" />Marcar reparada</Button>;
  const actions = (canReport || repair) && (
    <>
      {canReport && (
        <>
          <Link className="cc-btn cc-btn--secondary" href={report}>Reportar falla</Link>
          <Link className={`cc-btn cc-btn--${repair ? 'secondary' : 'primary'}`} href={`/equipos/uso?equipo=${id}`}><Icon name="add" />Registrar uso</Link>
        </>
      )}
      {repair}
    </>
  );
  return (
    <Screen title={one?.name ?? 'Equipo'} subtitle={one && `${ownershipOf(one)} · ${placeOf(one)}`} back="/equipos" needs="equipment.read" action={actions} footer={repair || (canReport && <Link className="cc-btn cc-btn--danger" href={report}><Icon name="warning" />Reportar falla</Link>)}>
      {status === undefined && !one && <LoadingList label="Cargando el equipo" />}
      {status === 404 && <Message title="No encontramos este equipo" detail="Vuelve a la lista para elegir otro." />}
      {status !== undefined && status !== 404 && !one && <LoadProblem status={status} title="No pudimos cargar el equipo" onRetry={reload} />}
      {one && (
        <>
          {one.archived_at && <Alert tone="info">Este equipo está archivado. Su historial se conserva.</Alert>}
          {one.failures.map((failure) => <OpenFailure key={failure.id} failure={failure} href={`/equipos/${id}/falla/${failure.id}`} />)}
          {repair && canReport && <div className="cc-only-phone"><Link className="cc-btn cc-btn--tertiary" href={report}>Reportar otra falla</Link></div>}
          <Cover equipment={one} />
          <Figures key={`figures-${one.version}`} equipment={one} />
          <div className="cc-company">
            <div className="cc-stack">
              {one.hourly_cost && <Cost cost={one.hourly_cost} />}
              <NextService equipment={one} />
              {!one.archived_at && (canUse || canManage) && <Shortcuts equipment={one} canUse={canUse} canManage={canManage} onChange={reload} />}
            </div>
            <div className="cc-company__main">
              <History equipment={one} onChange={reload} />
              <section className="cc-card cc-section" aria-label="Datos">
                <div><Badge {...states[one.status]}>{states[one.status].label}</Badge></div>
                <dl className="cc-facts">
                  <div><dt>Contador</dt><dd>{meterOf(one.meter_value, one)}</dd></div>
                  <div><dt>Operador</dt><dd>{one.operator ?? 'Sin operador'}</dd></div>
                </dl>
              </section>
            </div>
          </div>
          <Photos equipment={one} canManage={canManage} onChange={reload} />
          {canManage && <Manage key={`manage-${one.version}`} equipment={one} onChange={reload} />}
        </>
      )}
      {one && repairing && <RepairSheet one={one} failure={repairing} onClose={() => { setRepairing(undefined); reload(); }} />}
    </Screen>
  );
}

/** The cost of an hour, apart. A desktop also has here its meter and what was spent this month, for who sees costs. */
function Figures({ equipment }: { equipment: Equipment }) {
  const { data } = useLoad<{ spent_this_month_cents?: number }>(`/api/equipment/${equipment.id}/events?limit=1`);
  const month = new Intl.DateTimeFormat('es-MX', { month: 'long', timeZone: 'UTC' }).format(new Date(useToday()));
  const hour = equipment.hourly_cost?.total_cents;
  const left = Number(equipment.next_maintenance_meter) - Number(equipment.meter_value);
  const spent = data?.spent_this_month_cents;
  return (
    <>
      {typeof hour === 'number' && (
        <div className="cc-only-phone">
          <section className="cc-card cc-hero" aria-label="Cuesta por hora"><p className="cc-note">Cuesta por hora</p><p className="cc-amount">{money(hour)}</p></section>
        </div>
      )}
      <section className="cc-only-desktop" aria-label="Resumen">
        <dl className="cc-figures">
          {typeof hour === 'number' && <div className="cc-card"><dt>Cuesta por hora</dt><dd>{money(hour)}<small className="cc-note cc-block">Equipo, operador y {equipment.kind === 'vehicle' ? 'combustible' : 'diésel'}</small></dd></div>}
          <div className="cc-card"><dt>Contador</dt><dd>{meterOf(equipment.meter_value, equipment)}<small className="cc-note cc-block">{left > 0 ? `Faltan ${meterOf(left, equipment)} para servicio` : serviceOf(equipment).text}</small></dd></div>
          {spent !== undefined && <div className="cc-card"><dt>Gasto en {month}</dt><dd>{money(spent)}<small className="cc-note cc-block">Combustible, servicios y reparaciones aprobados</small></dd></div>}
        </dl>
      </section>
    </>
  );
}

/** When its next service is due, and how much of the way there it has used since the last one. */
function NextService({ equipment }: { equipment: Equipment }) {
  const { isDue, text } = serviceOf(equipment);
  const interval = Number(equipment.maintenance_interval);
  const used = Math.min(Math.max(interval - (Number(equipment.next_maintenance_meter) - Number(equipment.meter_value)), 0), interval);
  return (
    <section className="cc-card cc-section" aria-labelledby="service">
      <h2 id="service"><span className="cc-only-phone">Próximo mantenimiento</span><span className="cc-only-desktop">Próximo servicio</span></h2>
      <p className={isDue ? 'cc-field__error' : 'cc-note'}>{equipment.meter_unit === 'km' ? 'A los' : 'A las'} {meterOf(equipment.next_maintenance_meter, equipment)}. {text}</p>
      {interval > 0 && <div className={isDue ? 'cc-progress cc-progress--over' : 'cc-progress'}><progress aria-label="Usado desde el último servicio" max={interval} value={used} /></div>}
    </section>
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

function OpenFailure({ failure, href }: { failure: Failure; href: string }) {
  const isStopped = failure.severity === 'critical';
  const usable = isStopped ? 'No se puede usar.' : failure.severity === 'medium' ? 'Úsalo con cuidado.' : 'Puede seguir trabajando.';
  return (
    <section className="cc-section" aria-label="Falla sin resolver">
      <Alert tone={isStopped ? 'error' : 'warning'}>{failure.description.replace(/\.*$/, '.')} {usable}</Alert>
      <div className="cc-card cc-section">
        <h2 className="cc-only-desktop">Falla</h2>
        <dl className="cc-facts">
          <div><dt>Tipo</dt><dd>{failureTypes[failure.failure_type] ?? 'Otra'}</dd></div>
          <div><dt>Reportó</dt><dd>{[failure.reported_by, momentName(failure.reported_at, new Date())].filter(Boolean).join(', ')}</dd></div>
        </dl>
        <PhotoList photos={failure.photos ?? []} label="la falla" />
      </div>
      <Link className="cc-btn cc-btn--secondary" href={href}><Icon name="warning" />Ver la falla</Link>
    </section>
  );
}

/** Informative: only the uses that are registered are charged to a project. */
function Cost({ cost }: { cost: HourlyCost }) {
  return (
    <section className="cc-card cc-section" aria-labelledby="cost">
      <h2 id="cost" className="cc-only-desktop">Costo por hora</h2>
      <dl className="cc-facts">
        <div><dt>Equipo</dt><dd>{perHour(cost.base_cents)}</dd></div>
        <div><dt>Operador</dt><dd>{perHour(cost.operator_cents)}</dd></div>
        <div><dt>Combustible</dt><dd>{perHour(cost.fuel_cents)}</dd></div>
        <div className="cc-facts__total"><dt><span className="cc-only-phone">Por hora</span><span className="cc-only-desktop">Total</span></dt><dd>{perHour(cost.total_cents)}</dd></div>
      </dl>
      {cost.total_cents === null && <p className="cc-note">Faltan las horas de trabajo al mes para calcularlo.</p>}
    </section>
  );
}
