'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Screen } from '@/components/navigation/screen';
import { Button } from '@/components/ui/button';
import { WageWarnings, WorkerForm } from '../worker-form';

export function NewWorker() {
  const router = useRouter();
  const [warnings, setWarnings] = useState<string[]>();
  const leave = () => router.replace('/personal');
  return (
    <Screen title="Nuevo trabajador" back="/personal" needs="worker.write" footer={!warnings && <Button type="submit" form="worker">Guardar trabajador</Button>}>
      {warnings ? <WageWarnings warnings={warnings} onContinue={leave} /> : <WorkerForm id="worker" onDone={(saved) => (saved.warnings ? setWarnings(saved.warnings) : leave())} actions={(busy) => <Button type="submit" busy={busy} className="cc-desktop-action">Guardar trabajador</Button>} />}
    </Screen>
  );
}
