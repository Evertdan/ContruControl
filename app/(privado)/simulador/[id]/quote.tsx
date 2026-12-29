'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useSend } from '@/components/use-send';
import type { WholeSimulation } from '../simulation';

/** Makes a draft with the price of what is saved. */
export function useConvert() {
  const router = useRouter();
  const { busy, problem, send } = useSend();
  // One for each saved version, the same while it is open: a lost answer does not make two quotes.
  const [ids] = useState(() => new Map<string, string>());
  async function convert({ id, version }: { id: string; version: number }) {
    const key = `${id}:${version}`;
    const quoteId = ids.get(key) ?? crypto.randomUUID();
    ids.set(key, quoteId);
    if (await send('POST', `/api/simulations/${id}/convert`, { id: quoteId, version })) router.push(`/cotizaciones/${quoteId}/editar`);
  }
  return { busy, problem, convert };
}

/** What becomes of it as a quote. The client and the advance are completed in the draft. */
export function Quote({ simulation: { quote_id } }: { simulation: WholeSimulation }) {
  return (
    <section className="cc-card cc-section" aria-labelledby="quote">
      <h2 id="quote">Cotizar</h2>
      <p>Crea un borrador con el precio guardado, que no cambia. Tu cliente verá los conceptos, no tus costos ni tu nota.</p>
      {quote_id && <p><Link href={`/cotizaciones/${quote_id}`}>Ver la última cotización que hiciste con ella</Link></p>}
    </section>
  );
}
