'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useList } from '@/components/use-list';
import { useLoad } from '@/components/use-load';
import { measure } from '@/core/shared/measure';
import { permissions } from '@/core/shared/permissions';
import { MoveLinks } from '../move-links';
import { MovementRows } from '../movement-rows';
import { useOwnPlaces } from '../own-places';
import type { Photo } from '../photos';
import type { Movement, Stock } from '../stock';
import { Count } from './count';
import { Minimum } from './minimum';
import { OrderSheet } from './order-it';
import { Places } from './places';

/** Where there is of a material, and how it got there. */
export function MaterialDetail({ id }: { id: string }) {
  const { organization: { role } } = useMember();
  const [canEdit, canMove, canOrder] = [permissions['material.write'][role], permissions['inventory.move'][role], permissions['order.create'][role]];
  const { status, data, reload } = useLoad<{ data: Stock[] }>(`/api/inventory/stock?material_id=${id}`);
  const { rows, next, reload: reloadMovements } = useList<Movement>('/api/inventory/movements', { material_id: id });
  const [step, setStep] = useState<'count' | 'minimum' | 'order'>();
  const material = data?.data[0];
  const photo = useLoad<{ photos?: Photo[] }>(`/api/materials/${id}`).data?.photos?.find((one) => one.status === 'ready');
  const own = useOwnPlaces();
  const short = material?.places.filter((one) => one.status !== 'enough') ?? [];
  const close = () => setStep(undefined);
  const done = () => { close(); reload(); reloadMovements(); };
  const count = own.length > 0 && <Button variant="secondary" onClick={() => setStep('count')}><Icon name="sliders" />Ajustar existencia</Button>;
  const minimum = own.length > 0 && <Button variant="secondary" onClick={() => setStep('minimum')}>Cambiar mínimo</Button>;
  const use = canMove && <Link className="cc-btn cc-btn--secondary" href={`/inventario/usar?material=${id}`}><Icon name="minus" />Usar</Link>;
  const edit = canEdit && <Link className="cc-btn cc-btn--secondary" href={`/inventario/${id}/editar`}>Editar material y fotos</Link>;
  // What is on site, when there is one place of that kind to speak of.
  const sites = material?.places.filter((one) => one.kind === 'project') ?? [];
  const site = sites.length === 1 ? sites[0] : undefined;
  const main = <><MoveLinks material={id} part="title" />{canOrder && <Button onClick={() => setStep('order')}><Icon name="add" />Pedir</Button>}</>;
  return (
    <Screen
      title={material?.name ?? 'Material'} subtitle={material && `${measure(material.quantity, material.unit)} en total`} back="/inventario" needs="inventory.read"
      action={material && <>{use}{count}{main}</>} footer={material && (canMove || canOrder) && <div className="cc-row cc-row--fill">{main}</div>}
    >
      {status === undefined && !data && <LoadingList label="Cargando el material" />}
      {status !== undefined && !data && <LoadProblem status={status} title="No pudimos cargar el material" onRetry={reload} />}
      {data && !material && <Message title="No encontramos este material" detail="Vuelve al inventario para elegir otro." />}
      {material && (
        <>
          {short.map((one) => (
            <Alert key={one.location_id} tone={one.status === 'negative' ? 'error' : 'warning'}>
              {one.status === 'negative' ? `${one.name} tiene ${measure(one.quantity, material.unit)}: falta registrar una entrada o un traslado.` : `${one.name} tiene ${measure(one.quantity, material.unit)}; el mínimo es ${one.minimum_quantity}.`}
            </Alert>
          ))}
          <div className="cc-company cc-material">
            <div className="cc-material__side">
              {/* eslint-disable-next-line @next/next/no-img-element -- a private file, or a drawing that only decorates */}
              <img className="cc-drawing" src={photo ? `/api/files/${photo.id}` : '/ilustraciones/bodega.svg'} alt={photo ? `Foto de ${material.name}` : ''} />
              <div className="cc-only-phone">
                <div className="cc-card cc-hero" role="group" aria-labelledby="on-hand">
                  <p id="on-hand" className="cc-note">{site ? 'Hay en la obra' : 'Hay en total'}</p>
                  <strong className="cc-material__hay">{measure((site ?? material).quantity, material.unit)}</strong>
                  {site?.minimum_quantity != null && <p className="cc-note">Mínimo {site.minimum_quantity}</p>}
                </div>
              </div>
            </div>
            <div className="cc-company__main">
              <Places material={material} />
              <section className="cc-card cc-list" aria-labelledby="movements">
                <h2 id="movements">Movimientos</h2>
                {rows?.length === 0 && <p className="cc-note cc-material__more">Aún no hay movimientos.</p>}
                {rows && rows.length > 0 && <MovementRows rows={rows.slice(0, 5)} label="Últimos movimientos" isOfMaterial />}
                {rows && (rows.length > 5 || next.isLeft) && <p className="cc-material__more"><Link href={`/inventario/movimientos?material=${id}`}>Ver todos</Link></p>}
              </section>
              <div className="cc-only-phone">
                {count}
                <div className="cc-row cc-row--fill">{use}{minimum}</div>
                {edit}
              </div>
              <div className="cc-only-desktop"><div className="cc-row">{minimum}{edit}</div></div>
            </div>
          </div>
          {step === 'order' && <OrderSheet material={material} onClose={close} />}
          {step === 'count' && <Count material={material} places={own} onClose={close} onDone={done} />}
          {step === 'minimum' && <Minimum material={material} places={own} onClose={close} onDone={done} />}
        </>
      )}
    </Screen>
  );
}
