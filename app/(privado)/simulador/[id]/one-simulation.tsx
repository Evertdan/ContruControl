'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Icon } from '@/components/ui/icon';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { useIsWide } from '../../inventario/place-picker';
import { Editor, type EditorHandle } from '../editor';
import type { WholeSimulation } from '../simulation';
import { Quote, useConvert } from './quote';

export function OneSimulation({ id }: { id: string }) {
  const { status, data: one, reload } = useLoad<WholeSimulation>(`/api/simulations/${id}`);
  const editor = useRef<EditorHandle>(null);
  const isWide = useIsWide();
  const { busy, problem, convert } = useConvert();
  const [unsaved, setUnsaved] = useState<number>();
  // A quote takes the saved price, and what is on the screen can be another one.
  function quote(simulation: WholeSimulation) {
    if (!editor.current?.hasChanges()) return void convert(simulation);
    setUnsaved(simulation.version);
    window.scrollTo({ top: 0 });
  }
  const save = <Button variant="secondary" onClick={() => editor.current?.save()}>Guardar</Button>;
  return (
    <Screen
      title={one?.name ?? 'Simulación'} subtitle={isWide ? 'Simulador: ¿me conviene este precio?' : 'Simulación'} back="/simulador" needs="simulator.use"
      action={one && (
        <>
          <Link className="cc-btn cc-btn--secondary" href="/simulador/comparar">Comparar</Link>
          {save}
          <Button busy={busy} onClick={() => quote(one)}><Icon name="file" />Convertir en cotización</Button>
        </>
      )}
      footer={one && <div className="cc-row cc-row--fill">{save}<Button busy={busy} onClick={() => quote(one)}>Cotizar</Button></div>}
    >
      {status === undefined && !one && <LoadingList label="Cargando la simulación" />}
      {status === 404 && <Message title="No encontramos esta simulación" detail="Vuelve a la lista para elegir otra." />}
      {status !== undefined && status !== 404 && !one && <LoadProblem status={status} title="No pudimos cargar la simulación" onRetry={reload} />}
      {problem && <Alert tone="error">{problem.message}</Alert>}
      {one && unsaved === one.version && <Alert tone="warning">Guarda los cambios antes de cotizar.</Alert>}
      {one && <Editor ref={editor} key={one.version} simulation={one} onSaved={reload} onReload={reload} />}
      {one && <Quote simulation={one} />}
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
