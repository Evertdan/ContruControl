'use client';
import { useRouter } from 'next/navigation';
import { Screen } from '@/components/navigation/screen';
import { Button } from '@/components/ui/button';
import { WorkerForm } from '../worker-form';

export function NewWorker() {
  const router = useRouter();
  return (
    <Screen title="Nuevo trabajador" back="/personal" needs="worker.write" footer={<Button type="submit" form="worker">Guardar trabajador</Button>}>
      <WorkerForm id="worker" onDone={() => router.replace('/personal')} actions={(busy) => <Button type="submit" busy={busy} className="cc-desktop-action">Guardar trabajador</Button>} />
    </Screen>
  );
}
