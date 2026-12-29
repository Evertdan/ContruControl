'use client';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { Sheet } from '@/components/ui/sheet';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useList, useSettled } from '@/components/use-list';
import type { Draft } from '@/core/quotes/domain/draft';
import { formatPhone } from '@/core/shared/contact';
import { type Client, ClientForm } from '../../clientes/client-form';

type Props = { client: Draft['client']; error?: string; onChange: (client: NonNullable<Draft['client']>) => void };

/** The latest clients, a search, and adding one without leaving the quote. */
export function ClientStep({ client, error, onChange }: Props) {
  const [search, setSearch] = useState('');
  const q = useSettled(search.trim());
  const { status, rows, reload } = useList<Client>('/api/clients', { q, order: 'recent', limit: '5' }, { type: 'client', text: ({ name, contact_name, phone }) => `${name} ${contact_name} ${phone}` });
  const [isAdding, setIsAdding] = useState(false);
  const isListed = rows?.some(({ id }) => id === client?.id);
  const option = (one: Pick<Client, 'id' | 'name'>, detail: string) => (
    <button key={one.id} type="button" className="cc-choice" aria-pressed={one.id === client?.id} onClick={() => onChange({ id: one.id, name: one.name })}>
      <span className="cc-grow"><strong>{one.name}</strong><span className="cc-note cc-block">{detail}</span></span>
      {one.id === client?.id && <Icon name="check" />}
    </button>
  );
  return (
    <>
      <TextField label="Busca un cliente" type="search" placeholder="Nombre, contacto o teléfono" maxLength={100} value={search} onChange={(event) => setSearch(event.target.value)} />
      {error && <p className="cc-field__error" role="alert">{error}</p>}
      {status === undefined && <LoadingList label="Cargando tus clientes" />}
      {status !== undefined && !rows && <LoadProblem status={status} title="No pudimos cargar tus clientes" onRetry={reload} />}
      {rows && (
        <fieldset className="cc-choices">
          <legend>{q ? 'Clientes que coinciden' : status === 0 ? 'Clientes en este teléfono' : 'Clientes recientes'}</legend>
          {client && !isListed && option(client, 'Elegido')}
          {rows.map((one) => option(one, `${one.contact_name} · ${formatPhone(one.phone)}`))}
        </fieldset>
      )}
      {rows?.length === 0 && (q ? <Message title="No encontramos ese cliente" detail="Agrégalo aquí mismo." /> : !client && <Message title="Aún no tienes clientes" detail="Agrega el primero aquí mismo." />)}
      <Button variant="secondary" onClick={() => setIsAdding(true)}><Icon name="add" />Agregar cliente nuevo</Button>
      {isAdding && (
        <Sheet open side title="Nuevo cliente" onClose={() => setIsAdding(false)}>
          <ClientForm id="client" onDone={({ id, name }) => { onChange({ id, name }); setSearch(''); setIsAdding(false); reload(); }} actions={(busy) => (
            <div className="cc-row">
              <Button variant="secondary" onClick={() => setIsAdding(false)}>Cancelar</Button>
              <Button type="submit" busy={busy}>Guardar</Button>
            </div>
          )} />
        </Sheet>
      )}
    </>
  );
}
