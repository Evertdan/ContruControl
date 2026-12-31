'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Screen } from '@/components/navigation/screen';
import { useSent } from '@/components/offline/use-sent';
import { useOffline, useRecords } from '@/components/offline/sync';
import { LoadingList, Message, StatePanel } from '@/components/ui/states';
import { useAskedId } from '@/components/use-asked-id';
import { readMaterials } from '@/lib/offline/inventory';
import { type Known, type Kind, MoveForm } from './move-form';
import { useIsWide } from './place-picker';
import type { Place } from './stock';

/** What was used or changed place, with and without a signal: it is saved in the phone and leaves from there. */
export function Move({ kind }: { kind: Kind }) {
  const asked = useAskedId('material');
  const { store, state, isUnavailable } = useOffline();
  const places = useRecords<Place & { archived_at: string | null }>('place');
  const [materials, setMaterials] = useState<Known[]>();
  const [saved, setSaved] = useState<string>();
  const [footer, setFooter] = useState<HTMLElement | null>(null);
  const isWide = useIsWide();
  useEffect(() => {
    if (store) readMaterials(store).then((read) => setMaterials(read.materials), () => setMaterials([]));
  }, [store, state]);
  const isDownloaded = state !== undefined && state !== 'syncing';
  const isReady = asked !== undefined && materials && places && (isDownloaded || (materials.length > 0 && places.length > 0));
  const open = places?.filter((one) => !one.archived_at && (kind === 'transfer' || one.kind === 'project')) ?? [];
  const known = materials?.filter(({ archived_at }) => !archived_at) ?? [];
  const back = asked ? `/inventario/${asked}` : '/inventario';
  return (
    <Screen title={kind === 'consumption' ? 'Usar material' : isWide ? 'Trasladar material' : 'Trasladar'} back={back} needs="inventory.move" footer={<div className="cc-slot" ref={setFooter} />}>
      {isUnavailable ? <Message error title="Este navegador no puede guardar tus capturas" detail="Actualízalo, o sal del modo privado, e intenta de nuevo." />
        : saved ? <Saved id={saved} kind={kind} />
        : !isReady ? <LoadingList label="Preparando el inventario" />
        : known.length === 0 ? <Message title="Aún no hay materiales" detail="Los que recibas de un pedido aparecen aquí." />
        : open.length < (kind === 'transfer' ? 2 : 1) ? <Message title={kind === 'transfer' ? 'Falta a dónde llevarlo' : 'No tienes obras activas'} detail={kind === 'transfer' ? 'Para trasladar hacen falta dos lugares: bodegas u obras.' : 'El material se usa en una obra.'} />
        : <MoveForm kind={kind} materials={known} places={open} materialId={asked!} onSaved={setSaved} isWide={isWide} footer={footer} back={back} />}
    </Screen>
  );
}

function Saved({ id, kind }: { id: string; kind: Kind }) {
  const { state, problem } = useSent(id);
  if (state === 'refused' || state === 'conflict') {
    return (
      <StatePanel icon="warning" title="El servidor no aceptó este movimiento" detail={`${problem} Sigue guardado en este dispositivo.`}>
        <Link className="cc-btn cc-btn--primary" href="/pendientes">Ver qué hacer</Link>
      </StatePanel>
    );
  }
  return (
    <StatePanel icon={state === 'arrived' ? 'check' : 'cloud'} title={kind === 'transfer' ? 'Traslado registrado' : 'Uso registrado'} detail={state === 'arrived' ? 'El inventario ya se actualizó.' : 'Guardado en este dispositivo. El inventario se actualiza al subirlo.'}>
      <Link className="cc-btn cc-btn--primary" href="/inventario">Volver al inventario</Link>
    </StatePanel>
  );
}
