'use client';
import { useState } from 'react';
import { TextAreaField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useLoad } from '@/components/use-load';
import type { WholeAccount } from './account';

/** The server wrote the message; the person can change it, and sends it. */
export function Remind({ reminder: { message: proposed, url }, name, onClose }: { reminder: { message: string; url: string }; name: string; onClose: () => void }) {
  const [message, setMessage] = useState(proposed);
  return (
    <Sheet open title="Recordar cobro" onClose={onClose}>
      <p><strong>{name}</strong><span className="cc-note cc-block">Por WhatsApp</span></p>
      <TextAreaField label="Mensaje" rows={4} maxLength={1000} value={message} onChange={(event) => setMessage(event.target.value)} />
      <p className="cc-note">Se abre WhatsApp con el mensaje listo. Tú decides si lo envías.</p>
      <a className="cc-btn cc-btn--primary" href={`${url.split('?')[0]}?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer" onClick={onClose}>Abrir WhatsApp</a>
    </Sheet>
  );
}

/** From the list, which does not bring the message: the account is read first. */
export function RemindListed({ id, onClose }: { id: string; onClose: () => void }) {
  const { status, data, reload } = useLoad<WholeAccount>(`/api/receivables/${id}`);
  if (data?.reminder) return <Remind reminder={data.reminder} name={data.debtor_name} onClose={onClose} />;
  return (
    <Sheet open title="Recordar cobro" onClose={onClose}>
      {status === undefined && <LoadingList label="Cargando la cuenta" />}
      {data && <Message title="Esta cuenta ya no tiene saldo por cobrar" />}
      {status !== undefined && !data && <LoadProblem status={status} title="No pudimos cargar la cuenta" onRetry={reload} />}
    </Sheet>
  );
}
