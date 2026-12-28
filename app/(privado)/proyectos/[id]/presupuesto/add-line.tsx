'use client';
import { type FormEvent, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { useSend } from '@/components/use-send';

export function AddLine({ project, onClose, onDone }: { project: string; onClose: () => void; onDone: () => void }) {
  const { busy, problem, send } = useSend();
  const [id] = useState(() => crypto.randomUUID());
  const [name, setName] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!busy && (await send('POST', `/api/projects/${project}/budget-categories`, { id, name }))) onDone();
  }
  return (
    <Sheet open title="Agregar partida" onClose={() => { if (!busy) onClose(); }}>
      <form className="cc-form" onSubmit={submit} noValidate>
        {problem && !problem.fields.name && <Alert tone="error">{problem.message}</Alert>}
        <TextField label="Nombre de la partida" maxLength={100} value={name} error={problem?.fields.name} onChange={(event) => setName(event.target.value)} />
        <div className="cc-row">
          <Button variant="secondary" disabled={busy} onClick={onClose}>Cancelar</Button>
          <Button type="submit" busy={busy}>Agregar</Button>
        </div>
      </form>
    </Sheet>
  );
}
