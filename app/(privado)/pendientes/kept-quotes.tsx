'use client';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Icon } from '@/components/ui/icon';
import type { Draft } from '@/core/quotes/domain/draft';
import type { Kept } from '@/lib/offline/drafts';

export type KeptQuote = Kept<{ draft: Draft }>;
/** One that the server has keeps its id; a new one has only one place. */
const addressOf = (place: string) => (place === 'quote:new' ? '/cotizaciones/nueva' : `/cotizaciones/nueva?borrador=${encodeURIComponent(place.replace('quote:', ''))}`);

/** What was written in a quote and not saved. It does not go up by itself: the person decides when it is ready. */
export function KeptQuotes({ quotes }: { quotes: KeptQuote[] }) {
  return (
    <section className="cc-section" aria-labelledby="kept">
      <h2 id="kept">Cotizaciones sin guardar</h2>
      <ul className="cc-stack">
        {quotes.map(({ id, content: { draft } }) => {
          const name = draft.project_name || 'Cotización sin nombre';
          return (
            <li key={id} className="cc-card">
              <div className="cc-waiting">
                <Icon name="file" size={24} />
                <div>
                  <strong>{name}</strong>
                  <span className="cc-note">{draft.client?.name ?? 'Sin cliente'}</span>
                  <Badge tone="neutral" icon="file">Solo en este dispositivo</Badge>
                  <div className="cc-row"><Link className="cc-btn cc-btn--secondary" href={addressOf(id)} aria-label={`Seguir: ${name}`}>Seguir</Link></div>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
