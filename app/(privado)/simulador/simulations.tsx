'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Screen } from '@/components/navigation/screen';
import { Badge } from '@/components/ui/badge';
import { TextField } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { LoadMore } from '@/components/ui/load-more';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { useList, useSettled } from '@/components/use-list';
import { money } from '../finanzas/movement-status';
import { goalOf, type Listed, marginOf } from './simulation';

/** The prices that the company tried. Its clients never see them. */
export function Simulations() {
  const [search, setSearch] = useState('');
  const q = useSettled(search.trim());
  const { status, rows, reload, next } = useList<Listed>('/api/simulations', { q });
  const add = <><Link className="cc-btn cc-btn--primary" href="/simulador/nueva"><Icon name="add" />Nueva simulación</Link><Link className="cc-btn cc-btn--secondary" href="/simulador/comparar">Comparar</Link></>;
  return (
    <Screen title="Simulador" subtitle="¿Me conviene este precio?" needs="simulator.use" action={add}>
      <TextField label="Buscar por nombre" type="search" value={search} maxLength={100} onChange={(event) => setSearch(event.target.value)} />
      {status === undefined && <LoadingList label="Cargando las simulaciones" />}
      {status !== undefined && !rows && <LoadProblem status={status} title="No pudimos cargar las simulaciones" onRetry={reload} />}
      {rows?.length === 0 && (q ? <Message title="Ninguna simulación coincide" detail="Prueba con otra búsqueda." /> : <Message title="Aún no hay simulaciones" detail="Escribe tus costos y un precio, y te decimos cuánto ganas." />)}
      {rows && rows.length > 0 && (
        <>
          <ul className="cc-links" aria-label="Simulaciones">
            {rows.map((one) => (
              <li key={one.id}>
                <Link href={`/simulador/${one.id}`}>
                  <span><strong>{one.name}</strong><span className="cc-note cc-block">Costo {money(one.cost_cents)} · Precio {money(one.price_cents)}</span><Badge {...goalOf(one)}>{goalOf(one).label}</Badge></span>
                  <span className="cc-amount">{marginOf(one.margin_bp)}</span>
                </Link>
              </li>
            ))}
          </ul>
          <LoadMore {...next} />
          <p className="cc-note">El porcentaje es margen sobre venta.</p>
        </>
      )}
      <div className="cc-only-phone">{add}</div>
    </Screen>
  );
}
