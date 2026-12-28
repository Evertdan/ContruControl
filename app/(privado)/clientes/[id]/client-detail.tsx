'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Icon } from '@/components/ui/icon';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { formatPhone } from '@/core/shared/contact';
import { permissions } from '@/core/shared/permissions';
import type { Client } from '../client-form';
import { Statement } from '../../reportes/clientes/statement';
import { Contact } from './contact';
import { ClientSummary } from './summary';

export function ClientDetail({ id }: { id: string }) {
  const { organization } = useMember();
  const { status, data: client, reload } = useLoad<Client>(`/api/clients/${id}`);
  const { busy, problem, send, forget } = useSend();
  const [isBilling, setIsBilling] = useState(false);
  const [isArchiving, setIsArchiving] = useState(false);
  const canWrite = Boolean(permissions['client.write'][organization.role]);
  async function archive(action: 'archive' | 'unarchive') {
    const saved = await send('POST', `/api/clients/${id}/${action}`);
    setIsArchiving(false);
    if (saved) reload();
  }
  const facts = client && [['Contacto', client.contact_name], ['Teléfono', formatPhone(client.phone)], ['Correo', client.email], ['Ciudad', client.city], ['Dirección', client.address], ['RFC', client.rfc], ['Notas', client.notes]].filter(([, value]) => value);
  const quote = client && canWrite && !client.archived_at && <Link className="cc-btn cc-btn--primary" href={`/cotizaciones/nueva?cliente=${id}`}><Icon name="add" />Nueva cotización</Link>;
  return (
    <Screen title={client?.name ?? 'Cliente'} back="/clientes" needs="client.read" footer={quote} action={quote}>
      {problem && <Alert tone="error">{problem.message}</Alert>}
      {status === undefined && <LoadingList label="Cargando al cliente" />}
      {status === 404 && <Message title="No encontramos este cliente" detail="Vuelve a la lista para elegir otro." />}
      {status !== undefined && status !== 404 && !client && <LoadProblem status={status} title="No pudimos cargar a este cliente" onRetry={reload} />}
      {client?.archived_at && <Alert tone="info" action={canWrite && <Button variant="tertiary" busy={busy} onClick={() => archive('unarchive')}>Restaurar</Button>}>Este cliente está archivado. Sus cotizaciones y obras conservan su nombre.</Alert>}
      {client && canWrite && <Contact client={client} />}
      {facts && (
        <ClientSummary id={id}>
          <section className="cc-card" aria-labelledby="contact">
            <h2 id="contact">Datos de contacto</h2>
            <dl className="cc-facts">{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
          </section>
        </ClientSummary>
      )}
      {client && permissions['income.read'][organization.role] && <div className="cc-row"><Button variant="secondary" onClick={() => setIsBilling(true)}>Estado de cuenta</Button></div>}
      {client && isBilling && <Statement client={client} onClose={() => setIsBilling(false)} />}
      {client && canWrite && !client.archived_at && (
        <div className="cc-row">
          <Link className="cc-btn cc-btn--secondary" href={`/proyectos/nuevo?cliente=${id}`}>Nueva obra</Link>
          <Link className="cc-btn cc-btn--secondary" href={`/clientes/${id}/editar`}>Editar cliente</Link>
          <Button variant="tertiary" onClick={() => { forget(); setIsArchiving(true); }}>Archivar</Button>
        </div>
      )}
      <ConfirmDialog open={isArchiving} title="Archivar cliente" confirm="Archivar" busy={busy} onConfirm={() => void archive('archive')} onClose={() => { if (!busy) setIsArchiving(false); }}>
        <p>{client?.name} deja de aparecer en tu lista. Sus cotizaciones y obras conservan su nombre, y puedes restaurarlo.</p>
      </ConfirmDialog>
    </Screen>
  );
}
