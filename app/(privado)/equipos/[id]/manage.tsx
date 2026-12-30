'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useSend } from '@/components/use-send';
import type { Equipment } from '../equipment';
import { Assign, ChangeStatus } from './change';

/** Edits, archives or restores it. One that is archived is no longer offered. */
export function Manage({ equipment, onChange }: { equipment: Equipment; onChange: () => void }) {
  const { id, name, archived_at } = equipment;
  const [step, setStep] = useState<'assign' | 'status'>();
  const sheet = { equipment, onClose: () => setStep(undefined), onDone: () => { setStep(undefined); onChange(); } };
  const { busy, problem, send, forget } = useSend();
  const [isAsking, setIsAsking] = useState(false);
  async function archive(action: 'archive' | 'unarchive') {
    const isDone = await send('POST', `/api/equipment/${id}/${action}`, {});
    setIsAsking(false);
    if (isDone) onChange();
  }
  return (
    <>
      {problem && <Alert tone="error">{problem.message}</Alert>}
      <div className="cc-row">
        {archived_at ? <Button variant="secondary" busy={busy} onClick={() => void archive('unarchive')}>Restaurar</Button> : (
          <>
            <Link className="cc-btn cc-btn--secondary" href={`/equipos/${id}/servicio`}>Registrar servicio</Link>
            <Button variant="secondary" onClick={() => setStep('assign')}>Asignar</Button>
            <Button variant="secondary" onClick={() => setStep('status')}>Cambiar estado</Button>
            <Link className="cc-btn cc-btn--tertiary" href={`/equipos/${id}/editar`}>Editar</Link>
            <Button variant="tertiary" onClick={() => { forget(); setIsAsking(true); }}>Archivar</Button>
          </>
        )}
      </div>
      {step === 'assign' && <Assign {...sheet} />}
      {step === 'status' && <ChangeStatus {...sheet} />}
      <ConfirmDialog open={isAsking} title="Archivar equipo" confirm="Archivar" busy={busy} onConfirm={() => void archive('archive')} onClose={() => { if (!busy) setIsAsking(false); }}>
        {name} dejará de aparecer al registrar uso y combustible. Su historial se conserva.
      </ConfirmDialog>
    </>
  );
}
