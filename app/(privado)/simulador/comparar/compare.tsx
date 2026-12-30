'use client';
import Link from 'next/link';
import { useState } from 'react';
import { ExportList } from '@/components/files/export-list';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { LoadMore } from '@/components/ui/load-more';
import { LoadingList, LoadProblem, Message } from '@/components/ui/states';
import { DataTable } from '@/components/ui/table';
import { useList } from '@/components/use-list';
import { compare } from '@/core/simulator/domain/compare';
import { money } from '../../finanzas/movement-status';
import { useConvert } from '../[id]/quote';
import { goalOf, type Listed, marginOf } from '../simulation';

/** The most that an export admits. */
const most = 20;

/** Chooses two or more, and says which one earns more. */
export function Compare() {
  const { status, rows, reload, next } = useList<Listed>('/api/simulations', { limit: '100' });
  const [chosen, setChosen] = useState<string[]>([]);
  const [isShown, setIsShown] = useState(false);
  const some = rows?.filter(({ id }) => chosen.includes(id)) ?? [];
  const toggle = (id: string) => setChosen((all) => (all.includes(id) ? all.filter((one) => one !== id) : [...all, id]));
  return (
    <Screen title="Comparar simulaciones" subtitle="El margen es sobre venta" back="/simulador" needs="simulator.use">
      {status === undefined && <LoadingList label="Cargando las simulaciones" />}
      {status !== undefined && !rows && <LoadProblem status={status} title="No pudimos cargar las simulaciones" onRetry={reload} />}
      {rows && rows.length < 2 && <Message title="Hacen falta dos simulaciones" detail="Guarda al menos dos para compararlas." />}
      {rows && rows.length > 1 && !isShown && (
        <>
          <fieldset className="cc-choices">
            <legend>Elige de 2 a {most}</legend>
            {rows.map(({ id, name, margin_bp }) => <label key={id} className="cc-check"><input type="checkbox" checked={chosen.includes(id)} disabled={!chosen.includes(id) && chosen.length >= most} onChange={() => toggle(id)} />{name} · {marginOf(margin_bp)}</label>)}
          </fieldset>
          <LoadMore {...next} />
          <Button disabled={some.length < 2} onClick={() => setIsShown(true)}>Comparar</Button>
        </>
      )}
      {isShown && <Result some={some} onBack={() => setIsShown(false)} />}
    </Screen>
  );
}

function Result({ some, onBack }: { some: Listed[]; onBack: () => void }) {
  const winner = compare(some);
  const { busy, problem, convert } = useConvert();
  const sorted = some.toSorted((one, other) => other.margin_bp - one.margin_bp);
  return (
    <>
      <section className="cc-card cc-section" aria-labelledby="compared">
        <h2 id="compared">Resultado</h2>
        <DataTable
          caption="Comparación de simulaciones" rows={sorted} rowKey={({ id }) => id} empty={null}
          columns={[
            { key: 'name', header: 'Simulación', cell: ({ id, name }) => <Link href={`/simulador/${id}`}>{name}</Link> },
            { key: 'cost', header: 'Costo', numeric: true, cell: ({ cost_cents }) => money(cost_cents) },
            { key: 'price', header: 'Precio', numeric: true, cell: ({ price_cents }) => money(price_cents) },
            { key: 'profit', header: 'Ganas', numeric: true, cell: ({ price_cents, cost_cents }) => money(price_cents - cost_cents) },
            { key: 'margin', header: 'Margen', numeric: true, cell: ({ margin_bp }) => marginOf(margin_bp) },
            { key: 'goal', header: 'Tu meta', cell: (one) => (winner?.best.id === one.id ? <Badge tone="success" icon="check">Más margen</Badge> : <Badge {...goalOf(one)}>{goalOf(one).label}</Badge>) },
          ]}
        />
        <p>{winner ? `${winner.best.name} deja ${winner.points} ${winner.points === 1 ? 'punto' : 'puntos'} más de margen que la siguiente.` : 'Las mejores dejan el mismo margen.'}</p>
      </section>
      {problem && <Alert tone="error">{problem.message}</Alert>}
      <div className="cc-row">
        <Button variant="secondary" onClick={onBack}>Elegir otras</Button>
        <ExportList type="simulations" title="Comparación de simulaciones" filters={{ ids: some.map(({ id }) => id).join(',') }} />
        {winner && <Button busy={busy} onClick={() => void convert(winner.best)}>Cotizar {winner.best.name}</Button>}
      </div>
    </>
  );
}
