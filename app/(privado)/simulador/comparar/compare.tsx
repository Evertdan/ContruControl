'use client';
import Link from 'next/link';
import { useState } from 'react';
import { createPortal } from 'react-dom';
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
import { Thumb } from '../../inventario/photos';
import { useIsWide } from '../../inventario/place-picker';
import { useConvert } from '../[id]/quote';
import { goalOf, type Listed, marginOf } from '../simulation';

/** The most that an export admits. */
const most = 20;

/** Chooses two or more, and says which one earns more. */
export function Compare() {
  const { status, rows, reload, next } = useList<Listed>('/api/simulations', { limit: '100' });
  const [chosen, setChosen] = useState<string[]>([]);
  const [isShown, setIsShown] = useState(false);
  const isWide = useIsWide();
  const [action, setAction] = useState<HTMLDivElement | null>(null);
  const [footer, setFooter] = useState<HTMLDivElement | null>(null);
  const some = rows?.filter(({ id }) => chosen.includes(id)) ?? [];
  const toggle = (id: string) => setChosen((all) => (all.includes(id) ? all.filter((one) => one !== id) : [...all, id]));
  return (
    <Screen
      title={isShown && !isWide ? 'Comparar' : 'Comparar simulaciones'} subtitle={isShown && !isWide ? `${some.length} simulaciones` : 'El margen es sobre venta'} back="/simulador" needs="simulator.use"
      action={<div className="cc-slot" ref={setAction} />} footer={<div className="cc-slot" ref={setFooter} />}
    >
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
      {isShown && <Result some={some} isWide={isWide} slot={isWide ? action : footer} onBack={() => setIsShown(false)} />}
    </Screen>
  );
}

/** A margin below zero leaves its bar empty. */
const Bar = ({ name, margin_bp }: Listed) => <progress max={100} value={Math.max(margin_bp, 0) / 100} aria-label={`Margen de ${name}`} />;

type Shown = { some: Listed[]; isWide: boolean; /** Where the actions go: beside the title or at the bottom. */ slot: HTMLElement | null; onBack: () => void };
function Result({ some, isWide, slot, onBack }: Shown) {
  const winner = compare(some);
  const { busy, problem, convert } = useConvert();
  const sorted = some.toSorted((one, other) => other.margin_bp - one.margin_bp);
  const badge = (one: Listed) => (winner?.best.id === one.id ? <Badge tone="success" icon="check">Más margen</Badge> : <Badge {...goalOf(one)}>{goalOf(one).label}</Badge>);
  const gain = ({ price_cents, cost_cents }: Listed) => money(Math.abs(price_cents - cost_cents));
  const actions = (
    <>
      <ExportList type="simulations" title="Comparación de simulaciones" filters={{ ids: some.map(({ id }) => id).join(',') }} summary={`${some.length} simulaciones con costo, precio y margen.`} />
      {winner && <Button busy={busy} onClick={() => void convert(winner.best)}>Cotizar {winner.best.name}</Button>}
    </>
  );
  return (
    <>
      {isWide ? (
        <section className="cc-card cc-compare__table" aria-label="Resultado">
          <DataTable
            caption="Resultado" rows={sorted} rowKey={({ id }) => id} empty={null}
            columns={[
              { key: 'name', header: 'Simulación', cell: (one) => <span className="cc-named"><Thumb icon="calculator" /><span><Link href={`/simulador/${one.id}`}>{one.name}</Link><span className="cc-block">{badge(one)}</span></span></span> },
              { key: 'cost', header: 'Costo', numeric: true, cell: ({ cost_cents }) => money(cost_cents) },
              { key: 'price', header: 'Precio', numeric: true, cell: ({ price_cents }) => money(price_cents) },
              { key: 'profit', header: 'Ganas', numeric: true, cell: (one) => money(one.price_cents - one.cost_cents) },
              { key: 'margin', header: 'Margen', cell: (one) => <span className="cc-progress"><Bar {...one} /><strong>{marginOf(one.margin_bp)}</strong></span> },
            ]}
          />
        </section>
      ) : sorted.map((one) => (
        <section key={one.id} className="cc-card cc-section" aria-labelledby={`compared-${one.id}`}>
          <div className="cc-sim__name"><h2 id={`compared-${one.id}`}><Link href={`/simulador/${one.id}`}>{one.name}</Link></h2>{badge(one)}</div>
          <p className="cc-sim__name">Margen <strong>{marginOf(one.margin_bp)}</strong></p>
          <div className="cc-progress"><Bar {...one} /></div>
          <dl className="cc-facts">
            <div><dt>Precio</dt><dd>{money(one.price_cents)}</dd></div>
            <div><dt>Costo</dt><dd>{money(one.cost_cents)}</dd></div>
            <div className="cc-facts__total"><dt>{one.price_cents < one.cost_cents ? 'Pierdes' : 'Ganas'}</dt><dd>{gain(one)}</dd></div>
          </dl>
        </section>
      ))}
      <Alert tone="info">{winner ? `${winner.best.name} deja ${winner.points} ${winner.points === 1 ? 'punto' : 'puntos'} más de margen que la siguiente.` : 'Las mejores dejan el mismo margen.'}</Alert>
      {problem && <Alert tone="error">{problem.message}</Alert>}
      <Button variant="tertiary" onClick={onBack}>Elegir otras</Button>
      {slot && createPortal(isWide ? actions : <div className="cc-row cc-row--fill">{actions}</div>, slot)}
    </>
  );
}
