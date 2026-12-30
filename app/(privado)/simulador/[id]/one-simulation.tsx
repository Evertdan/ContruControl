'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { Editor } from '../editor';
import type { WholeSimulation } from '../simulation';
import { Quote } from './quote';

export function OneSimulation({ id }: { id: string }) {
  const { status, data: one, reload } = useLoad<WholeSimulation>(`/api/simulations/${id}`);
  return (
    <Screen title={one?.name ?? 'Simulación'} subtitle="Simulación" back="/simulador" needs="simulator.use">
      {status === undefined && !one && <LoadingList label="Cargando la simulación" />}
      {status === 404 && <Message title="No encontramos esta simulación" detail="Vuelve a la lista para elegir otra." />}
      {status !== undefined && status !== 404 && !one && <LoadProblem status={status} title="No pudimos cargar la simulación" onRetry={reload} />}
      {one && <Editor key={one.version} simulation={one} onSaved={reload} onReload={reload} />}
      {one && <Quote key={`quote-${one.version}`} simulation={one} />}
      {one && <Delete simulation={one} />}
    </Screen>
  );
}

/** Nothing depends on a simulation: it is deleted for good. */
function Delete({ simulation: { id, name, version } }: { simulation: WholeSimulation }) {
  const router = useRouter();
  const { busy, problem, send } = useSend();
  const [isAsking, setIsAsking] = useState(false);
  async function remove() {
    const isDone = await send('DELETE', `/api/simulations/${id}?version=${version}`);
    setIsAsking(false);
    if (isDone) router.replace('/simulador');
  }
  return (
    <>
      {problem && <Alert tone="error">{problem.message}</Alert>}
      <Button variant="tertiary" onClick={() => setIsAsking(true)}>Eliminar</Button>
      <ConfirmDialog open={isAsking} title="Eliminar simulación" confirm="Eliminar" busy={busy} onConfirm={() => void remove()} onClose={() => { if (!busy) setIsAsking(false); }}>
        {name} se borra para siempre. Las cotizaciones que hiciste con ella se conservan.
      </ConfirmDialog>
    </>
  );
}
