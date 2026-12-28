'use client';
import { type FormEvent, type ReactNode, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextAreaField, TextField } from '@/components/ui/field';
import { useSend } from '@/components/use-send';
import { formatPhone } from '@/core/shared/contact';

export type Client = Record<'id' | 'name' | 'contact_name' | 'phone', string> & Record<'email' | 'address' | 'city' | 'rfc' | 'notes' | 'archived_at', string | null> & { version: number };
type Props = { id: string; client?: Client; onDone: (client: Client) => void; onReload?: () => void; actions?: (busy: boolean) => ReactNode };

/** Without a client, it registers a new one. `actions` receives whether it is being sent. */
export function ClientForm({ id, client, onDone, onReload, actions }: Props) {
  const { busy, problem, send } = useSend();
  // Sending it again after losing the signal does not create another.
  const [newId] = useState(() => crypto.randomUUID());
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const written = Object.fromEntries(new FormData(event.currentTarget));
    const saved = client
      ? await send<Client>('PATCH', `/api/clients/${client.id}`, { ...written, version: client.version })
      : await send<Client>('POST', '/api/clients', { ...written, id: newId });
    if (saved) onDone(saved);
  }
  const text = (name: 'name' | 'contact_name' | 'email' | 'address' | 'city' | 'rfc' | 'notes') => ({ name, defaultValue: client?.[name] ?? '', error: problem?.fields[name] });
  return (
    <form id={id} method="post" className="cc-form" onSubmit={submit} noValidate>
      {problem && <Alert tone="error" action={problem.code === 'VERSION_CONFLICT' && onReload && <Button variant="tertiary" onClick={onReload}>Ver los datos actuales</Button>}>{problem.message}</Alert>}
      <TextField label="Nombre o razón social" {...text('name')} />
      <TextField label="Persona de contacto" {...text('contact_name')} />
      <TextField label="Teléfono" type="tel" name="phone" hint="Lo usamos para WhatsApp." defaultValue={client ? formatPhone(client.phone) : ''} error={problem?.fields.phone} />
      <TextField label="Correo (opcional)" type="email" {...text('email')} />
      <TextField label="Ciudad (opcional)" {...text('city')} />
      <TextField label="Dirección (opcional)" {...text('address')} />
      <TextField label="RFC (opcional)" autoCapitalize="characters" {...text('rfc')} />
      <TextAreaField label="Notas (opcional)" rows={3} {...text('notes')} />
      {actions?.(busy)}
    </form>
  );
}
