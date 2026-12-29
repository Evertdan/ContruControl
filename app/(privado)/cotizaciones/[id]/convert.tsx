'use client';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField, TextField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';

type Person = { id: string; name: string | null; email: string; role: string; status: string; is_me: boolean };
type Props = { id: string; name: string; location: string; onClose: () => void; onDone: (name: string) => void };

/** The accepted quote becomes a project with its budget and its advance. The server does it only once. */
export function Convert({ id, name, location, onClose, onDone }: Props) {
  const { busy, problem, send } = useSend();
  const team = useLoad<{ items: Person[] }>('/api/settings/team');
  const managers = (team.data?.items ?? []).filter((one) => one.role === 'manager' && one.status === 'active' && !one.is_me);
  const [work, setWork] = useState({ name, location, start_date: '', execution_days: '' });
  const [manager, setManager] = useState('');
  const text = (field: keyof typeof work) => ({ value: work[field], error: problem?.fields[field], onChange: (event: { target: { value: string } }) => setWork({ ...work, [field]: event.target.value }) });
  async function convert() {
    // What is not a number goes as it was written, so the server says what is wrong.
    const days = /^\d+$/.test(work.execution_days.trim()) ? Number(work.execution_days) : work.execution_days;
    const project = await send<{ name: string }>('POST', `/api/quotes/${id}/convert`, { ...work, execution_days: days, members: manager ? [manager] : [] });
    if (project) onDone(project.name);
  }
  return (
    <Sheet open title="Crear la obra" onClose={() => { if (!busy) onClose(); }}>
      <p>Copiamos los conceptos al presupuesto. Solo se puede hacer una vez por cotización.</p>
      {problem && <Alert tone="error">{problem.message}</Alert>}
      <TextField label="Nombre de la obra" maxLength={200} {...text('name')} />
      <TextField label="Ubicación" autoComplete="street-address" maxLength={300} {...text('location')} />
      <div className="cc-pair cc-pair--short">
        <TextField label="Inicio" type="date" {...text('start_date')} />
        <TextField label="Días" inputMode="numeric" {...text('execution_days')} />
      </div>
      <SelectField label="Gerente" value={manager} error={problem?.fields.members} hint={team.status !== undefined && !team.data ? 'No pudimos cargar a tu equipo. Puedes asignarlo después.' : 'Tú también quedas en la obra.'} onChange={(event) => setManager(event.target.value)}>
        <option value="">Elegir después</option>
        {managers.map((one) => <option key={one.id} value={one.id}>{one.name ?? one.email}</option>)}
      </SelectField>
      <Button busy={busy} onClick={() => void convert()}>Crear obra</Button>
    </Sheet>
  );
}
