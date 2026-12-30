'use client';
import Link from 'next/link';
import { type ReactNode, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Screen } from '@/components/navigation/screen';
import { useOffline } from '@/components/offline/sync';
import { useSent } from '@/components/offline/use-sent';
import { LoadingList, Message, StatePanel } from '@/components/ui/states';
import { useAskedId } from '@/components/use-asked-id';
import { readFleet } from '@/lib/offline/equipment';

export type Machine = Awaited<ReturnType<typeof readFleet>>['equipment'][number];
/** `chosen` is the one it was opened from, or nothing. `footer` is where a phone keeps the action. */
type Form = { machines: Machine[]; chosen: string; onSaved: (operation: string) => void; footer: HTMLElement | null; back: string };
type Props = { title: string; /** What the panel says when it is saved. */ saved: string; children: (props: Form) => ReactNode };

/** Something of a machine that is captured with and without a signal: it is saved in the phone and leaves from there. */
export function Capture({ title, saved, children }: Props) {
  const asked = useAskedId('equipo');
  const { store, state, isUnavailable } = useOffline();
  const [machines, setMachines] = useState<Machine[]>();
  const [operation, setOperation] = useState<string>();
  const [footer, setFooter] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (store) readFleet(store).then((read) => setMachines(read.equipment.toSorted((a, b) => a.name.localeCompare(b.name, 'es-MX'))), () => setMachines([]));
  }, [store, state]);
  const isDownloaded = state !== undefined && state !== 'syncing';
  const back = asked ? `/equipos/${asked}` : '/equipos';
  return (
    <Screen title={title} subtitle={machines?.find(({ id }) => id === asked)?.name} back={back} needs="equipment.use" footer={<div className="cc-slot" ref={setFooter} />}>
      {isUnavailable ? <Message error title="Este navegador no puede guardar tus capturas" detail="Actualízalo, o sal del modo privado, e intenta de nuevo." />
        : operation ? <Saved operation={operation} title={saved} back={back} />
        : asked === undefined || !machines || (machines.length === 0 && !isDownloaded) ? <LoadingList label="Preparando los equipos" />
        : machines.length === 0 ? <Message title="No tienes equipos a cargo" detail="Aparecen aquí cuando los asignan a tu obra." />
        : children({ machines, chosen: machines.some(({ id }) => id === asked) ? asked : '', onSaved: setOperation, footer, back })}
    </Screen>
  );
}

/** The action of a form: fixed at the bottom of a phone, beside «Cancelar» on a desktop. */
export function Actions({ footer, back, children }: { footer: HTMLElement | null; back: string; children: ReactNode }) {
  return (
    <>
      <div className="cc-only-desktop"><div className="cc-row cc-row--fill"><Link className="cc-btn cc-btn--secondary" href={back}>Cancelar</Link>{children}</div></div>
      {footer && createPortal(<div className="cc-row cc-row--fill">{children}</div>, footer)}
    </>
  );
}

function Saved({ operation, title, back }: { operation: string; title: string; back: string }) {
  const { state, problem } = useSent(operation);
  if (state === 'refused' || state === 'conflict') {
    return (
      <StatePanel icon="warning" title="El servidor no aceptó este registro" detail={`${problem} Sigue guardado en este dispositivo.`}>
        <Link className="cc-btn cc-btn--primary" href="/pendientes">Ver qué hacer</Link>
      </StatePanel>
    );
  }
  return (
    <StatePanel icon={state === 'arrived' ? 'check' : 'cloud'} title={title} detail={state === 'arrived' ? 'La ficha del equipo ya se actualizó.' : 'Guardado en este dispositivo. Se sube solo al volver la señal.'}>
      <Link className="cc-btn cc-btn--primary" href={back}>Volver a equipos</Link>
    </StatePanel>
  );
}
