'use client';
import { useState } from 'react';
import { lastAccess } from '@/core/access/domain/last-access';

export type Tracking = { created_at: string; author: string | null; sent_at: string | null; first_viewed_at: string | null; decided_at: string | null; decision_source: 'client_link' | 'manual' | null; decision_reason: string | null; has_project: boolean };

/** What happened to the quote, the latest first. */
export function TrackingCard({ status, tracking: { created_at, author, sent_at, first_viewed_at, decided_at, decision_source, decision_reason, has_project } }: { status: string; tracking: Tracking }) {
  const [clock] = useState(() => ({ now: new Date(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }));
  const answer = status === 'rejected' ? 'rechazó' : 'aceptó';
  const events = ([
    [decided_at, decision_source === 'client_link' ? `El cliente la ${answer} desde el enlace` : `Se registró que el cliente la ${answer}`, decision_reason],
    [first_viewed_at, 'La vio el cliente', null],
    [sent_at, 'Enviada', null],
    [created_at, author ? `Creada por ${author}` : 'Creada', null],
  ] as const).filter((one): one is readonly [string, string, string | null] => one[0] !== null);
  return (
    <section className="cc-card" aria-labelledby="tracking">
      <h2 id="tracking">Seguimiento</h2>
      {has_project && <p>Ya se creó la obra desde esta cotización.</p>}
      <dl className="cc-facts">
        {events.sort(([one], [other]) => other.localeCompare(one)).map(([at, what, detail]) => <div key={what}><dt>{what}{detail && <span className="cc-note cc-block">{detail}</span>}</dt><dd>{lastAccess(at, clock)}</dd></div>)}
      </dl>
    </section>
  );
}
