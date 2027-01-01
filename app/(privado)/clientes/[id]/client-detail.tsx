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
import { formatDay } from '@/core/shared/dates';
import { permissions } from '@/core/shared/permissions';
import type { Client } from '../client-form';
import { Statement } from '../../reportes/clientes/statement';
import { ClientAccounts } from './accounts';
import { Contact } from './contact';
import { ClientSummary, type Money } from './summary';

export function ClientDetail({ id }: { id: string }) {
  const { organization } = useMember();
  const { status, data: client, reload } = useLoad<Client>(`/api/clients/${id}`);
  const summary = useLoad<Money>(`/api/clients/${id}/summary`);
  const { busy, problem, send, forget } = useSend();
  const [isBilling, setIsBilling] = useState(false);
  const [isArchiving, setIsArchiving] = useState(false);
  const canWrite = Boolean(permissions['client.write'][organization.role]);
  async function archive(action: 'archive' | 'unarchive') {
    const saved = await send('POST', `/api/clients/${id}/${action}`);
    setIsArchiving(false);
    if (saved) reload();
  }
  const facts = client && [['Persona', client.contact_name], ['Teléfono', formatPhone(client.phone)], ['Correo', client.email], ['Ciudad', client.city], ['Dirección', client.address], ['RFC', client.rfc]].filter(([, value]) => value);
  const quote = client && canWrite && !client.archived_at && <Link className="cc-btn cc-btn--primary" href={`/cotizaciones/nueva?cliente=${id}`}><Icon name="add" />Nueva cotización</Link>;
  const owed = summary.data?.pending_cents ?? 0;
  const since = summary.data && [`Cliente desde el ${formatDay(summary.data.client_since)}`, client?.city].filter(Boolean).join(' · ');
  const action = client && canWrite && <><Contact client={client} />{quote}</>;
  return (
    <Screen title={client?.name ?? 'Cliente'} subtitle={since || undefined} back="/clientes" needs="client.read" footer={quote} action={action || undefined}>
      {problem && <Alert tone="error">{problem.message}</Alert>}
      {status === undefined && <LoadingList label="Cargando al cliente" />}
      {status === 404 && <Message title="No encontramos este cliente" detail="Vuelve a la lista para elegir otro." />}
      {status !== undefined && status !== 404 && !client && <LoadProblem status={status} title="No pudimos cargar a este cliente" onRetry={reload} />}
      {client?.archived_at && <Alert tone="info" action={canWrite && <Button variant="tertiary" busy={busy} onClick={() => archive('unarchive')}>Restaurar</Button>}>Este cliente está archivado. Sus cotizaciones y obras conservan su nombre.</Alert>}
      {client && canWrite && <div className="cc-only-phone"><Contact client={client} isFilled /></div>}
      {client && facts && (
        <ClientSummary summary={summary} accounts={owed > 0 && permissions['income.read'][organization.role] && <ClientAccounts client={client} pending={owed} />}>
          <section className="cc-card cc-section" aria-labelledby="contact">
            <h2 id="contact">Datos de contacto</h2>
            <dl className="cc-facts">{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
            {canWrite && !client.archived_at && <Link className="cc-btn cc-btn--secondary" href={`/clientes/${id}/editar`}>Editar datos</Link>}
          </section>
          {client.notes && <section className="cc-card cc-section" aria-labelledby="notes"><h2 id="notes">Notas</h2><p>{client.notes}</p></section>}
        </ClientSummary>
      )}
      <div className="cc-row">
        {client && permissions['income.read'][organization.role] && <Button variant="secondary" onClick={() => setIsBilling(true)}>Estado de cuenta</Button>}
        {client && canWrite && !client.archived_at && (
          <>
            <Link className="cc-btn cc-btn--secondary" href={`/proyectos/nuevo?cliente=${id}`}>Nueva obra</Link>
            <Button variant="tertiary" onClick={() => { forget(); setIsArchiving(true); }}>Archivar</Button>
          </>
        )}
      </div>
      {client && isBilling && <Statement client={client} onClose={() => setIsBilling(false)} />}
      <ConfirmDialog open={isArchiving} title="Archivar cliente" confirm="Archivar" busy={busy} onConfirm={() => void archive('archive')} onClose={() => { if (!busy) setIsArchiving(false); }}>
        <p>{client?.name} deja de aparecer en tu lista. Sus cotizaciones y obras conservan su nombre, y puedes restaurarlo.</p>
      </ConfirmDialog>
    </Screen>
  );
}
