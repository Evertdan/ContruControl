'use client';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Icon, type IconName } from '@/components/ui/icon';
import { lastAccess } from '@/core/access/domain/last-access';

export type Tracking = { created_at: string; author: string | null; sent_at: string | null; first_viewed_at: string | null; decided_at: string | null; decision_source: 'client_link' | 'manual' | null; decision_reason: string | null; has_project: boolean; has_link?: boolean };

type Event<At = string | null> = readonly [at: At, what: string, detail: string | null, icon: IconName, tone: 'success' | 'error' | 'neutral'];

/** What happened to the quote, the latest first. */
export function TrackingCard({ status, tracking: { created_at, author, sent_at, first_viewed_at, decided_at, decision_source, decision_reason, has_project }, onRemind }: { status: string; tracking: Tracking; onRemind?: () => void }) {
  const [clock] = useState(() => ({ now: new Date(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }));
  const isRejected = status === 'rejected';
  const answer = isRejected ? 'rechazó' : 'aceptó';
  const all: Event[] = [
    [decided_at, decision_source === 'client_link' ? `El cliente la ${answer} desde el enlace` : `Se registró que el cliente la ${answer}`, decision_reason, isRejected ? 'close' : 'check', isRejected ? 'error' : 'success'],
    [first_viewed_at, 'La vio el cliente', null, 'check', 'success'],
    [sent_at, 'Enviada', null, 'upload', 'neutral'],
    [created_at, author ? `Creada por ${author}` : 'Creada', null, 'file', 'neutral'],
  ];
  const events = all.filter((one): one is Event<string> => one[0] !== null);
  return (
    <section className="cc-card cc-list" aria-labelledby="tracking">
      <h2 id="tracking">Seguimiento</h2>
      {has_project && <p className="cc-list__empty">Ya se creó la obra desde esta cotización.</p>}
      <ul>
        {events.sort(([one], [other]) => other.localeCompare(one)).map(([at, what, detail, icon, tone]) => (
          <li key={what}>
            <span className={`cc-list__icon cc-tone--${tone}`}><Icon name={icon} size={24} /></span>
            <span><strong>{what}</strong>{detail && <span className="cc-note cc-block">{detail}</span>}<small className="cc-block">{lastAccess(at, clock)}</small></span>
          </li>
        ))}
      </ul>
      {onRemind && <div className="cc-only-desktop cc-list__action"><Button variant="secondary" onClick={onRemind}><Icon name="upload" />Enviar recordatorio</Button></div>}
    </section>
  );
}
