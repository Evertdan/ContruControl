'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useSend } from '@/components/use-send';
import type { WholeSimulation } from '../simulation';

/** A draft with the price of what is saved. The client and the advance are completed in it. */
export function Quote({ simulation: { id, version, quote_id } }: { simulation: WholeSimulation }) {
  const router = useRouter();
  const { busy, problem, send } = useSend();
  // The same while it is open: a lost answer does not make two quotes.
  const [quoteId] = useState(() => crypto.randomUUID());
  async function convert() {
    if (await send('POST', `/api/simulations/${id}/convert`, { id: quoteId, version })) router.push(`/cotizaciones/${quoteId}/editar`);
  }
  return (
    <section className="cc-card cc-section" aria-labelledby="quote">
      <h2 id="quote">Cotizar</h2>
      {problem && <Alert tone="error">{problem.message}</Alert>}
      <p>Crea un borrador con el precio guardado, que no cambia. Tu cliente verá los conceptos, no tus costos ni tu nota.</p>
      {quote_id && <p><Link href={`/cotizaciones/${quote_id}`}>Ver la última cotización que hiciste con ella</Link></p>}
      <Button variant="secondary" busy={busy} onClick={() => void convert()}>Convertir en cotización</Button>
    </section>
  );
}
