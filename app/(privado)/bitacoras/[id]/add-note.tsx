'use client';
import { useState } from 'react';
import { useSend } from '@/components/use-send';
import { NoteSheet } from '../note-sheet';

/** A note after the closing. Its id stays while it is open, so a lost answer does not write it twice. */
export function AddNote({ id, onClose, onDone }: { id: string; onClose: () => void; onDone: () => void }) {
  const { busy, problem, send } = useSend();
  const [noteId] = useState(() => crypto.randomUUID());
  async function save(body: string) {
    if (await send('POST', `/api/daily-logs/${id}/notes`, { id: noteId, body })) onDone();
  }
  return <NoteSheet busy={busy} error={problem?.fields.body} problem={problem?.fields.body ? undefined : problem?.message} onSend={(body) => void save(body)} onClose={onClose} />;
}
