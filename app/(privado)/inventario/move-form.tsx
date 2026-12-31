'use client';
import { useToday } from '@/components/navigation/today';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { createPortal } from 'react-dom';
import { useOffline, useRecords } from '@/components/offline/sync';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField, TextField } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { useLoad } from '@/components/use-load';
import { measure } from '@/core/shared/measure';
import { numberText } from '@/core/shared/number';
import { captureMove, isLess, type readMaterials, stockAfter } from '@/lib/offline/inventory';
import type { Tool } from './herramienta/tool';
import type { Place } from './stock';

export type Kind = 'consumption' | 'transfer';
export type Known = Awaited<ReturnType<typeof readMaterials>>['materials'][number];
type Props = { kind: Kind; materials: Known[]; places: Place[]; /** The one it was opened from, or nothing. */ materialId: string; onSaved: (operation: string) => void; isWide: boolean; /** Where a phone keeps the actions. */ footer: HTMLElement | null; back: string };
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'es-MX');
const amount = /^\d{1,10}(\.\d{1,4})?$/;

export function MoveForm({ kind, materials, places, materialId, onSaved, isWide, footer, back }: Props) {
  const { store, syncNow } = useOffline();
  const budgets = useRecords<{ id: string; categories: { id: string; name: string }[] }>('budget');
  const today = useToday();
  const [chosen, setChosen] = useState(() => (materials.some(({ id }) => id === materialId) ? materialId : ''));
  const [from, setFrom] = useState(() => (places.length === 1 ? places[0]!.id : ''));
  const [to, setTo] = useState('');
  /** The line it leaves from, once the person chose it: until then, the suggested one. */
  const [line, setLine] = useState<string>();
  const [text, setText] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isBusy, setIsBusy] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const isTransfer = kind === 'transfer';
  const material = materials.find(({ id }) => id === chosen);
  const quantity = numberText(text.trim());
  const isAmount = amount.test(quantity) && Number(quantity) > 0;
  const nameOf = (id: string) => places.find((one) => one.id === id)?.name;
  const levelOf = (id: string) => material?.places.find(({ location_id }) => location_id === id);
  const thereIs = (id: string) => levelOf(id)?.quantity ?? '0';
  const linesOf = (place: string) => budgets?.find(({ id }) => id === places.find((one) => one.id === place)?.project_id)?.categories ?? [];
  const categories = linesOf(isTransfer ? to : from);
  const origins = isTransfer ? linesOf(from) : [];
  const suggested = origins.find(({ id }) => id === levelOf(from)?.budget_category_id)?.id ?? '';
  const left = material && from && isAmount ? stockAfter(thereIs(from), quantity, -1) : undefined;
  const minimum = levelOf(from)?.minimum_quantity;
  // The same limit as the list: reaching the minimum is already low.
  const isLow = left !== undefined && Boolean(minimum) && !isLess(minimum!, left);
  const isShort = left !== undefined && (left.startsWith('-') || isLow);
  const arrives = left !== undefined && isTransfer && to && to !== from ? stockAfter(thereIs(to), quantity, 1) : undefined;
  const atLeast = levelOf(to)?.minimum_quantity;
  const unit = material?.unit ?? '';
  const short = isLow ? (isLess(left!, minimum!) ? `menos que el mínimo de ${minimum}` : 'justo el mínimo') : '';
  // A phone says how much there is in the choice itself; a desktop and a use, under the quantity.
  const isInChoice = isTransfer && !isWide;
  const there = material && from && !isInChoice ? `Hay ${thereIs(from)} en ${nameOf(from)}.` : undefined;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isBusy || !store) return;
    const said = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    const wrong: Record<string, string> = {
      ...(!material && { material: 'Elige un material.' }), ...(!from && { from: isTransfer ? 'Elige de dónde sale.' : 'Elige la obra.' }), ...(!isAmount && { quantity: 'Escribe una cantidad mayor a cero.' }),
      ...((!said.occurred_on || said.occurred_on > today) && { occurred_on: 'Elige una fecha que ya pasó.' }),
      ...(isTransfer && !to && { to: 'Elige a dónde llega.' }), ...(isTransfer && to && to === from && { to: 'Elige un lugar distinto.' }), ...(isTransfer && !said.carried_by?.trim() && { carried_by: 'Escribe quién lo lleva.' }),
    };
    setErrors(wrong);
    if (Object.keys(wrong).length > 0) return;
    setIsBusy(true);
    setHasFailed(false);
    const common = { material_id: chosen, quantity, occurred_on: said.occurred_on!, budget_category_id: said.budget_category_id || null };
    try {
      const operation = await captureMove(store, isTransfer ? { ...common, type: 'transfer', from_location_id: from, to_location_id: to, carried_by: said.carried_by!.trim(), ...(said.from_budget_category_id && { from_budget_category_id: said.from_budget_category_id }) } : { ...common, type: 'consumption', location_id: from, notes: said.notes?.trim() || null });
      syncNow();
      onSaved(operation);
    } catch {
      setHasFailed(true);
      setIsBusy(false);
    }
  }
  const options = (withStock: boolean) => [...places].sort(byName).map(({ id, name }) => <option key={id} value={id}>{withStock && material ? `${name}, hay ${thereIs(id)}` : name}</option>);
  const send = <Button type="submit" form="move" busy={isBusy}>{!isTransfer ? 'Registrar' : isWide ? 'Trasladar' : 'Registrar traslado'}</Button>;
  const cancel = <Link className="cc-btn cc-btn--secondary" href={back}>Cancelar</Link>;
  const source = <SelectField label={!isTransfer ? 'Obra' : isWide ? 'Sale de' : 'De'} value={from} error={errors.from} onChange={(event) => { setFrom(event.target.value); setLine(undefined); }}><option value="">Elige uno</option>{options(isInChoice)}</SelectField>;
  return (
    <>
      <form id="move" className="cc-form cc-move" onSubmit={submit} noValidate>
        {hasFailed && <Alert tone="error">No pudimos guardarlo en este dispositivo. Libera espacio e intenta de nuevo.</Alert>}
        <SelectField label={isInChoice ? 'Qué se mueve' : 'Material'} value={chosen} error={errors.material} onChange={(event) => { setChosen(event.target.value); setLine(undefined); }}>
          <option value="">Elige uno</option>
          {[...materials].sort(byName).map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </SelectField>
        {isTransfer ? (
          <div className="cc-move__ends">
            {source}
            <SelectField label={isWide ? 'Llega a' : 'A'} value={to} error={errors.to} onChange={(event) => setTo(event.target.value)}><option value="">Elige uno</option>{options(false)}</SelectField>
          </div>
        ) : places.length > 1 && source}
        <TextField label={material ? `Cantidad, ${unit}` : 'Cantidad'} inputMode="decimal" autoComplete="off" value={text} error={errors.quantity} hint={there} onChange={(event) => setText(event.target.value)} />
        {origins.length > 0 && (
          <SelectField label="Partida de donde sale (opcional)" name="from_budget_category_id" value={line ?? suggested} hint={suggested ? 'Sugerimos la partida donde se cargó este material.' : undefined} onChange={(event) => setLine(event.target.value)}>
            <option value="">Sin partida</option>
            {origins.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </SelectField>
        )}
        {categories.length > 0 && (
          <SelectField key={isTransfer ? to : from} label={origins.length > 0 ? 'Partida a donde llega' : 'Partida'} name="budget_category_id" defaultValue="">
            <option value="">Sin partida</option>
            {categories.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </SelectField>
        )}
        {isTransfer ? <TextField label="Quién lo lleva" name="carried_by" maxLength={200} autoComplete="off" error={errors.carried_by} /> : <TextField label="Nota (opcional)" name="notes" maxLength={500} />}
        <TextField label="Fecha" type="date" name="occurred_on" max={today} defaultValue={today} error={errors.occurred_on} />
        {isShort && (
          <Alert tone="warning">
            {left.startsWith('-') ? `${nameOf(from)} quedaría con ${measure(left, unit)}. Puedes guardarlo; después revisa qué falta registrar.`
              : isTransfer ? `${nameOf(from)} queda con ${measure(left, unit)}, ${short}.` : `Quedarán ${measure(left, unit)}, ${short}.`}
            {isWide && arrives !== undefined && ` ${nameOf(to)} quedará con ${measure(arrives, unit)}.`}
          </Alert>
        )}
        {!isTransfer && left !== undefined && !isShort && <Alert tone="info">Quedarán {measure(left, unit)}.</Alert>}
        {isWide && !isShort && arrives !== undefined && (
          atLeast && isLess(atLeast, arrives) ? <Alert tone="success">{nameOf(to)} quedará con {measure(arrives, unit)}, arriba del mínimo de {atLeast}.</Alert>
            : <Alert tone="info">{nameOf(to)} quedará con {measure(arrives, unit)}.</Alert>
        )}
        {isInChoice && left !== undefined && (
          <div role="status">
            <dl className="cc-card cc-facts">
              <div><dt>{nameOf(from)} queda con</dt><dd>{measure(left, unit)}</dd></div>
              {arrives !== undefined && <div><dt>{nameOf(to)} queda con</dt><dd>{measure(arrives, unit)}</dd></div>}
            </dl>
          </div>
        )}
        <div className="cc-only-desktop"><div className="cc-row cc-row--fill">{cancel}{send}</div></div>
      </form>
      {footer && createPortal(isTransfer ? send : <div className="cc-row cc-row--fill">{cancel}{send}</div>, footer)}
      {isTransfer && from && <ToolsThere key={from} from={from} name={nameOf(from)!} />}
    </>
  );
}

/** A tool changes place from its own page, which needs a signal: here are those that can leave the origin. */
function ToolsThere({ from, name }: { from: string; name: string }) {
  const { data } = useLoad<{ data: Tool[] }>(`/api/assets?location_id=${from}&limit=100`);
  const tools = data?.data.filter(({ status }) => status === 'available' || status === 'in_use') ?? [];
  if (tools.length === 0) return null;
  return (
    <section className="cc-card cc-section" aria-labelledby="tools">
      <h2 id="tools">Herramienta en {name}</h2>
      <p className="cc-note">La herramienta se traslada desde su ficha.</p>
      <ul className="cc-links">
        {tools.map((one) => <li key={one.id}><Link href={`/inventario/herramienta/${one.id}`}><span><strong>{one.name}</strong><span className="cc-note cc-block">{one.code}</span></span><Icon name="chevron" /></Link></li>)}
      </ul>
    </section>
  );
}
