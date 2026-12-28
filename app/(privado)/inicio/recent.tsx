'use client';
import Link from 'next/link';
import { useState } from 'react';
import { momentName } from '@/components/offline/describe';
import { useList } from '@/components/use-list';

type Event = { id: string; at: string; author: string | null; summary: string };

/** The latest that was done. Without a signal it is left out: the rest of the start still helps. */
export function Recent({ projectId }: { projectId: string }) {
  const { rows } = useList<Event>('/api/audit', { limit: '5', project_id: projectId });
  const [now] = useState(() => new Date());
  if (!rows?.length) return null;
  return (
    <section className="cc-card cc-section" aria-labelledby="recent">
      <div className="cc-split"><h2 id="recent">Actividad reciente</h2><Link href="/ajustes/actividad">Ver historial</Link></div>
      <ul className="cc-stack cc-divided">
        {rows.map((one) => <li key={one.id}><div><strong>{one.summary}</strong><span className="cc-note cc-block">{one.author ?? 'Alguien del equipo'} · {momentName(one.at, now)}</span></div></li>)}
      </ul>
    </section>
  );
}
