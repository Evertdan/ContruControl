'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Screen } from '@/components/navigation/screen';
import { Button } from '@/components/ui/button';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import type { Worker } from '../../worker';
import { WageWarnings, WorkerForm } from '../../worker-form';

export function EditWorker({ id }: { id: string }) {
  const router = useRouter();
  const [warnings, setWarnings] = useState<string[]>();
  const leave = () => router.replace(`/personal/${id}`);
  const { status, data: worker, reload } = useLoad<Worker>(`/api/employees/${id}`);
  return (
    <Screen title="Editar trabajador" subtitle={worker?.name} back={`/personal/${id}`} needs="worker.write" footer={worker && !warnings && <Button type="submit" form="worker">Guardar cambios</Button>}>
      {status === undefined && <LoadingList label="Cargando al trabajador" />}
      {status === 404 && <Message title="No encontramos a este trabajador" detail="Vuelve a la lista para elegir otro." />}
      {status !== undefined && status !== 404 && !worker && <LoadProblem status={status} title="No pudimos cargar a este trabajador" onRetry={reload} />}
      {warnings && <WageWarnings warnings={warnings} onContinue={leave} />}
      {worker && !warnings && <WorkerForm key={worker.version} id="worker" worker={worker} onReload={reload} onDone={(saved) => (saved.warnings ? setWarnings(saved.warnings) : leave())} actions={(busy) => <Button type="submit" busy={busy} className="cc-desktop-action">Guardar cambios</Button>} />}
    </Screen>
  );
}
