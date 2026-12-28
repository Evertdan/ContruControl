'use client';
import { useState } from 'react';
import { useOffline } from '@/components/offline/sync';
import { sendAsNote, suggestNote } from '@/lib/offline/close-log';
import { LogProblem } from '@/lib/offline/daily-logs';
import type { Queued } from '@/lib/offline/queue';
import { NoteSheet } from '../bitacoras/note-sheet';

/** What arrived after the log was closed becomes a note, with the words that this person confirms. */
export function LateNote({ capture, onClose, onDone }: { capture: Queued; onClose: () => void; onDone: () => void }) {
  const { store, syncNow } = useOffline();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  async function send(body: string) {
    setBusy(true);
    try {
      await sendAsNote(store!, capture.id, body);
      syncNow();
      onDone();
    } catch (error) {
      setFailure(error instanceof LogProblem ? error.message : 'No pudimos guardar la nota en este dispositivo. Intenta de nuevo.');
      setBusy(false);
    }
  }
  return <NoteSheet text={suggestNote(capture)} busy={busy} error={failure} onSend={(body) => void send(body)} onClose={onClose} />;
}
