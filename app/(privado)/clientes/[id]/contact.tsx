'use client';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { TextAreaField } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { Sheet } from '@/components/ui/sheet';
import { callLink, greeting, mailLink, whatsAppLink } from '@/core/clients/domain/contact-link';
import { formatPhone } from '@/core/shared/contact';
import type { Client } from '../client-form';

/** Nothing is sent from here: it opens the app of the phone, and the person decides. */
export function Contact({ client, title = 'Mensaje al cliente', text = greeting(client.contact_name), isFilled = false }: { client: Pick<Client, 'contact_name' | 'phone' | 'email'>; title?: string; /** Where the message starts. */ text?: string; isFilled?: boolean }) {
  const [open, setOpen] = useState<'call' | 'message'>();
  const [message, setMessage] = useState(text);
  const close = () => setOpen(undefined);
  return (
    <>
      <div className={isFilled ? 'cc-row cc-row--fill' : 'cc-row'}>
        <Button variant="secondary" onClick={() => setOpen('call')}>Llamar</Button>
        <Button variant="secondary" onClick={() => setOpen('message')}><Icon name="upload" />WhatsApp</Button>
        {client.email && <a className="cc-btn cc-btn--secondary" href={mailLink(client.email)}>Correo</a>}
      </div>
      {open === 'call' && (
        <Sheet open title="Llamar" onClose={close}>
          <p><strong>{client.contact_name}</strong><span className="cc-note cc-block">{formatPhone(client.phone)}</span></p>
          <a className="cc-btn cc-btn--primary" href={callLink(client.phone)} onClick={close}>Llamar ahora</a>
          <Button variant="secondary" onClick={close}>Cancelar</Button>
        </Sheet>
      )}
      {open === 'message' && (
        <Sheet open title={title} onClose={close}>
          <p><strong>{client.contact_name}</strong><span className="cc-note cc-block">Por WhatsApp, al {formatPhone(client.phone)}</span></p>
          <TextAreaField label="Mensaje" rows={3} maxLength={1000} value={message} onChange={(event) => setMessage(event.target.value)} />
          <p className="cc-note">Se abre WhatsApp con el mensaje listo. Tú decides si lo envías.</p>
          <a className="cc-btn cc-btn--primary" href={whatsAppLink(client.phone, message)} target="_blank" rel="noreferrer" onClick={close}>Abrir WhatsApp</a>
        </Sheet>
      )}
    </>
  );
}
