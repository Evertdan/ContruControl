'use client';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { TextAreaField } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { Sheet } from '@/components/ui/sheet';
import { quoteReminder, whatsApp } from '@/core/quotes/domain/quote-message';

type Props = { quote: { folio: string | null; expires_on: string | null }; client: { name: string; contact_name?: string | null; phone?: string | null }; onClose: () => void };

const initials = (name: string) => name.split(/\s+/).slice(0, 2).map((word) => word[0]).join('').toUpperCase();

/** Opens WhatsApp with a message that the person can change. It does not change the quote. */
export function Remind({ quote, client, onClose }: Props) {
  const [message, setMessage] = useState(() => quoteReminder(quote, client.contact_name));
  const contact = client.contact_name ?? client.name;
  return (
    <Sheet open title="Recordar cotización" onClose={onClose}>
      <div className="cc-card cc-person">
        <span className="cc-avatar" aria-hidden="true">{initials(contact)}</span>
        <p><strong>{contact}</strong><span className="cc-note cc-block">Por WhatsApp</span></p>
      </div>
      <TextAreaField label="Mensaje" rows={4} maxLength={1000} value={message} onChange={(event) => setMessage(event.target.value)} />
      <p className="cc-note">Se abre WhatsApp con el mensaje listo. Tú decides si lo envías.</p>
      <div className="cc-row cc-row--fill">
        <div className="cc-only-desktop"><Button variant="secondary" onClick={onClose}>Cancelar</Button></div>
        <a className="cc-btn cc-btn--primary" href={whatsApp(message, client.phone)} target="_blank" rel="noopener noreferrer" onClick={onClose}><Icon name="upload" />Abrir WhatsApp</a>
      </div>
    </Sheet>
  );
}
