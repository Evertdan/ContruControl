'use client';
import { useState } from 'react';
import { TextAreaField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { quoteReminder, whatsApp } from '@/core/quotes/domain/quote-message';

type Props = { quote: { folio: string | null; expires_on: string | null }; client: { name: string; contact_name?: string | null; phone?: string | null }; onClose: () => void };

/** Opens WhatsApp with a message that the person can change. It does not change the quote. */
export function Remind({ quote, client, onClose }: Props) {
  const [message, setMessage] = useState(() => quoteReminder(quote, client.contact_name));
  return (
    <Sheet open title="Recordar cotización" onClose={onClose}>
      <p><strong>{client.contact_name ?? client.name}</strong><span className="cc-note cc-block">Por WhatsApp</span></p>
      <TextAreaField label="Mensaje" rows={4} maxLength={1000} value={message} onChange={(event) => setMessage(event.target.value)} />
      <p className="cc-note">Se abre WhatsApp con el mensaje listo. Tú decides si lo envías.</p>
      <a className="cc-btn cc-btn--primary" href={whatsApp(message, client.phone)} target="_blank" rel="noopener noreferrer" onClick={onClose}>Abrir WhatsApp</a>
    </Sheet>
  );
}
