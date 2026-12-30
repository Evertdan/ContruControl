'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import { useList } from '@/components/use-list';
import { useLoad } from '@/components/use-load';
import { permissions } from '@/core/shared/permissions';
import { money } from '../../finanzas/movement-status';
import { MoveLinks } from '../move-links';
import { MovementRows } from '../movement-rows';
import { useOwnPlaces } from '../own-places';
import { levels, type Movement, type Stock } from '../stock';
import { Count } from './count';
import { Minimum } from './minimum';
import { OrderIt } from './order-it';

/** Where there is of a material, and how it got there. */
export function MaterialDetail({ id }: { id: string }) {
  const canEdit = Boolean(permissions['material.write'][useMember().organization.role]);
  const { status, data, reload } = useLoad<{ data: Stock[] }>(`/api/inventory/stock?material_id=${id}`);
  const { rows, next, reload: reloadMovements } = useList<Movement>('/api/inventory/movements', { material_id: id });
  const [step, setStep] = useState<'count' | 'minimum'>();
  const material = data?.data[0];
  const own = useOwnPlaces();
  const short = material?.places.filter((one) => one.status !== 'enough') ?? [];
  const close = () => setStep(undefined);
  const done = () => { close(); reload(); reloadMovements(); };
  return (
    <Screen title={material?.name ?? 'Material'} subtitle={material && `${material.quantity} ${material.unit} en total`} back="/inventario" needs="inventory.read">
      {status === undefined && !data && <LoadingList label="Cargando el material" />}
      {status !== undefined && !data && <LoadProblem status={status} title="No pudimos cargar el material" onRetry={reload} />}
      {data && !material && <Message title="No encontramos este material" detail="Vuelve al inventario para elegir otro." />}
      {material && (
        <>
          {short.map((one) => (
            <Alert key={one.location_id} tone={one.status === 'negative' ? 'error' : 'warning'}>
              {one.status === 'negative' ? `${one.name} tiene ${one.quantity} ${material.unit}: falta registrar una entrada o un traslado.` : `${one.name} tiene ${one.quantity} ${material.unit}; el mínimo es ${one.minimum_quantity}.`}
            </Alert>
          ))}
          <section className="cc-card cc-section" aria-labelledby="places">
            <h2 id="places">Dónde hay</h2>
            <DataTable
              caption="Existencias" rows={material.places} rowKey={({ location_id }) => location_id} empty={<p className="cc-note">No hay en ningún lugar.</p>}
              columns={[
                { key: 'name', header: 'Ubicación', cell: ({ name, kind }) => <>{name}<span className="cc-note cc-block">{kind === 'project' ? 'Obra' : 'Bodega'}</span></> },
                { key: 'quantity', header: 'Hay', numeric: true, cell: ({ quantity }) => `${quantity} ${material.unit}` },
                { key: 'minimum', header: 'Mínimo', numeric: true, cell: ({ minimum_quantity }) => minimum_quantity ?? 'Sin mínimo' },
                { key: 'status', header: 'Estado', cell: ({ status: level }) => <Badge {...levels[level]}>{levels[level].label}</Badge> },
              ]}
            />
            {material.value_cents !== undefined && <p>Valor al último costo: <strong>{money(material.value_cents)}</strong></p>}
          </section>
          <MoveLinks material={id} />
          <OrderIt material={material} />
          {own.length > 0 && (
            <div className="cc-row">
              <Button variant="secondary" onClick={() => setStep('count')}>Ajustar existencia</Button>
              <Button variant="secondary" onClick={() => setStep('minimum')}>Cambiar mínimo</Button>
            </div>
          )}
          {canEdit && <Link href={`/inventario/${id}/editar`}>Editar material y fotos</Link>}
          <section className="cc-card cc-section" aria-labelledby="movements">
            <h2 id="movements">Movimientos</h2>
            {rows?.length === 0 && <p className="cc-note">Aún no hay movimientos.</p>}
            {rows && rows.length > 0 && <MovementRows rows={rows.slice(0, 5)} label="Últimos movimientos" isOfMaterial />}
            {rows && (rows.length > 5 || next.isLeft) && <Link href={`/inventario/movimientos?material=${id}`}>Ver todos</Link>}
          </section>
          {step === 'count' && <Count material={material} places={own} onClose={close} onDone={done} />}
          {step === 'minimum' && <Minimum material={material} places={own} onClose={close} onDone={done} />}
        </>
      )}
    </Screen>
  );
}
