'use client';
import Link from 'next/link';
import { useState } from 'react';
import { momentName } from '@/components/offline/describe';
import { useOffline } from '@/components/offline/sync';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { StatePanel } from '@/components/ui/states';
import { cancelClosing, captureNote } from '@/lib/offline/close-log';
import { LogProblem, type LogOf } from '@/lib/offline/daily-logs';
import { NoteSheet } from '../note-sheet';
import type { KnownLog } from '../use-log';

const failed = 'No pudimos guardar el cambio en este dispositivo. Intenta de nuevo.';
/** A log that is closed, or that this phone will close. It is only clarified, with or without a signal. */
export function ClosedDay({ log, shown: { id, isClosing, notes }, onChange }: { log: LogOf; shown: KnownLog; onChange: () => void }) {
  const { store, syncNow } = useOffline();
  const [open, setOpen] = useState<'note' | 'cancel'>();
  const [failure, setFailure] = useState<string>();
  const [now] = useState(() => new Date());
  async function change(action: () => Promise<unknown>) {
    setFailure(undefined);
    try {
      await action();
      setOpen(undefined);
      syncNow();
      onChange();
    } catch (error) {
      setFailure(error instanceof LogProblem ? error.message : failed);
    }
  }
  const waiting = notes.filter(({ isPending }) => isPending).length;
  return (
    <>
      <StatePanel icon={isClosing ? 'cloud' : 'check'} title={isClosing ? 'Día cerrado en este dispositivo' : 'Esta bitácora ya está cerrada'} detail={isClosing ? 'Recibe su folio y su hora cuando se suba, después de sus fotos.' : 'Lo que falte se agrega como nota aclaratoria.'}>
        {!isClosing && id && <Link className="cc-btn cc-btn--primary" href={`/bitacoras/${id}`}>Ver la bitácora</Link>}
        <Button variant="secondary" onClick={() => { setFailure(undefined); setOpen('note'); }}>Agregar nota aclaratoria</Button>
        {isClosing && <Button variant="tertiary" onClick={() => { setFailure(undefined); setOpen('cancel'); }}>Cancelar el cierre</Button>}
      </StatePanel>
      {notes.length > 0 && (
        <section className="cc-card cc-section" aria-labelledby="log-notes">
          <h2 id="log-notes">Notas aclaratorias</h2>
          <ul className="cc-stack">{notes.map((one) => <li key={one.id}>{one.body}<span className="cc-note cc-block">{one.isPending ? 'Por subir' : [one.author, momentName(one.created_at, now)].filter(Boolean).join(' · ')}</span></li>)}</ul>
        </section>
      )}
      {open === 'note' && <NoteSheet busy={false} error={failure} onSend={(body) => void change(() => captureNote(store!, log, body))} onClose={() => setOpen(undefined)} />}
      <ConfirmDialog open={open === 'cancel'} danger={waiting > 0} title="Cancelar el cierre" confirm="Cancelar el cierre" onClose={() => setOpen(undefined)} onConfirm={() => void change(() => cancelClosing(store!, log))}>
        <p>La bitácora vuelve a quedar abierta y puedes cambiarla.{waiting > 0 && ' Las notas que esperan se descartan.'}</p>
        {failure && <p role="alert">{failure}</p>}
      </ConfirmDialog>
    </>
  );
}
