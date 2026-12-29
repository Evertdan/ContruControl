'use client';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextAreaField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { useSend } from '@/components/use-send';

const reasons = [['price', 'Precio'], ['time', 'Tiempo'], ['competitor', 'Eligió a otro'], ['other', 'Otro']] as const;

/** The client said no by another way than the link. */
export function Reject({ id, onClose, onDone }: { id: string; onClose: () => void; onDone: () => void }) {
  const { busy, problem, send } = useSend();
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [isMissing, setIsMissing] = useState(false);
  async function reject() {
    setIsMissing(!reason);
    if (reason && (await send('POST', `/api/quotes/${id}/decide`, { decision: 'rejected', reason, note: note.trim() || null }))) onDone();
  }
  return (
    <Sheet open title="Marcar como rechazada" onClose={() => { if (!busy) onClose(); }}>
      {problem && <Alert tone="error">{problem.message}</Alert>}
      <fieldset className="cc-choices" aria-describedby={isMissing ? 'no-reason' : undefined}>
        <legend>¿Por qué?</legend>
        {reasons.map(([value, label]) => <label key={value} className="cc-check"><input type="radio" name="reason" checked={reason === value} onChange={() => { setReason(value); setIsMissing(false); }} /><span>{label}</span></label>)}
        {isMissing && <p id="no-reason" role="alert">Elige un motivo.</p>}
      </fieldset>
      <TextAreaField label="Nota (opcional)" rows={3} maxLength={400} value={note} error={problem?.fields.note} onChange={(event) => setNote(event.target.value)} />
      <div className="cc-row">
        <Button variant="secondary" disabled={busy} onClick={onClose}>Volver</Button>
        <Button variant="danger" busy={busy} onClick={() => void reject()}>Marcar rechazada</Button>
      </div>
    </Sheet>
  );
}
