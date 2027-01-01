'use client';
import { useState } from 'react';
import { momentName } from '@/components/offline/describe';
import { DataTable } from '@/components/ui/table';
import { money } from '../../../finanzas/movement-status';
import { moved } from '../../product';

export type Price = { id: string; price_cents: number; change_cents: number | null; recorded_at: string; author: string | null };

/** The latest 50, from the newest. */
export function History({ title, prices }: { title: string; prices: Price[] }) {
  const [now] = useState(() => new Date());
  return (
    <section className="cc-section cc-results" aria-labelledby="history">
      <h2 id="history">{title}</h2>
      <DataTable
        caption={title} rows={prices} rowKey={(one) => one.id} empty={null}
        columns={[
          { key: 'day', header: 'Fecha', cell: (one) => momentName(one.recorded_at, now) },
          { key: 'price', header: 'Precio', numeric: true, cell: (one) => money(one.price_cents) },
          { key: 'change', header: 'Cambio', cell: (one) => moved(one.change_cents) },
          { key: 'author', header: 'Quién', cell: (one) => one.author ?? 'Alguien que ya no está' },
        ]}
      />
    </section>
  );
}
