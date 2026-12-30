'use client';
import { type FormEvent, type Ref, useImperativeHandle, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { useSend } from '@/components/use-send';
import { centsOf } from '@/core/shared/money';
import { numberText } from '@/core/shared/number';
import { toPercent, toRate } from '@/core/shared/percent';
import { lineTotal, simulate } from '@/core/simulator/domain/simulate';
import { money } from '../finanzas/movement-status';
import { goalOf, marginOf, type WholeSimulation } from './simulation';

type Line = { key: string; description: string; unit: string; quantity: string; cost: string };
const amount = /^\d{1,10}(\.\d{1,4})?$/;
const clean = (text: string) => numberText(text.trim());
const pesos = (cents: number) => (cents / 100).toFixed(2);
/** What is not written yet counts as zero while it is simulated; saving asks for it. */
const costOf = ({ quantity, cost }: Line) => ({ quantity: amount.test(clean(quantity)) ? clean(quantity) : '0', unit_cost_cents: centsOf(cost) ?? 0 });

/** «Guardar» is in the frame of the screen, beside the title or below. */
export type EditorHandle = { save: () => void; hasChanges: () => boolean };
type Props = { simulation?: WholeSimulation; onSaved: (id: string) => void; onReload?: () => void };
/** Whether a price is worth it, calculated while it is written. */
export function Editor({ ref, simulation, onSaved, onReload }: Props & { ref?: Ref<EditorHandle> }) {
  const [price, setPrice] = useState(simulation ? pesos(simulation.price_cents) : '');
  const [target, setTarget] = useState(toPercent(simulation?.target_margin ?? '0.25'));
  const [lines, setLines] = useState<Line[]>(() => (simulation?.items ?? []).map(({ description, unit, quantity, unit_cost_cents }, place) => ({ key: String(place), description, unit, quantity, cost: pesos(unit_cost_cents) })));
  const [step, setStep] = useState<'add' | 'save'>();
  const rate = toRate(clean(target));
  const isTarget = /^0(\.\d{1,6})?$/.test(rate);
  const price_cents = centsOf(price) ?? 0;
  const result = simulate(lines.map(costOf), price_cents, isTarget ? rate : '0');
  const change = (key: string, part: Partial<Line>) => setLines((all) => all.map((one) => (one.key === key ? { ...one, ...part } : one)));
  const missing = price_cents <= 0 ? 'Escribe el precio de venta.' : !isTarget ? 'Escribe un margen menor a 100 %.' : lines.length === 0 ? 'Agrega al menos un costo.' : lines.some((one) => Number(costOf(one).quantity) === 0) ? 'Escribe la cantidad de cada costo.' : lines.some(({ cost }) => centsOf(cost) === undefined) ? 'Escribe cada costo con números.' : undefined;
  const [isTried, setIsTried] = useState(false);
  const goal = goalOf({ margin_bp: result.margin_bp, target_margin: isTarget ? rate : '0' }, result.reaches_target);
  const written = JSON.stringify([price, target, lines]);
  const [saved] = useState(written);
  useImperativeHandle(ref, () => ({
    hasChanges: () => written !== saved,
    save() {
      setIsTried(true);
      // What is missing is said at the top, far from the button of a phone.
      if (missing) window.scrollTo({ top: 0 });
      else setStep('save');
    },
  }));
  return (
    <>
      {isTried && missing && <Alert tone="error">{missing}</Alert>}
      {/* The result goes first on a phone, and to the right on a desktop. */}
      <div className="cc-company">
        {price_cents > 0 && lines.length > 0 && (
          <section className="cc-card cc-section" aria-labelledby="result" aria-live="polite">
            <h2 id="result">Tu margen sobre venta</h2>
            <p className="cc-row"><strong className="cc-amount">{marginOf(result.margin_bp)}</strong><Badge {...goal}>{goal.label}</Badge></p>
            <dl className="cc-facts">
              <div><dt>Precio</dt><dd>{money(price_cents)}</dd></div>
              <div><dt>Costo</dt><dd>{money(result.cost_cents)}</dd></div>
              <div className="cc-facts__total"><dt>{result.profit_cents < 0 ? 'Pierdes' : 'Ganas'}</dt><dd>{money(Math.abs(result.profit_cents))}</dd></div>
            </dl>
            <p>{result.reaches_target ? 'Alcanzas el margen que buscas.' : `Para ${target} % cobra al menos ${money(result.suggested_price_cents)}, o baja tu costo a ${money(result.max_cost_cents)}.`}</p>
          </section>
        )}
        <div className="cc-company__main">
          <div className="cc-pair">
            <TextField label="Precio de venta" inputMode="decimal" autoComplete="off" hint="Sin IVA." value={price} onChange={(event) => setPrice(event.target.value)} />
            <TextField label="Margen que buscas, %" inputMode="decimal" autoComplete="off" value={target} onChange={(event) => setTarget(event.target.value)} />
          </div>
          <section className="cc-card cc-section" aria-labelledby="costs">
            <h2 id="costs">Tus costos</h2>
            {lines.length === 0 && <p className="cc-note">Agrega lo que te cuesta: mano de obra, materiales, fletes.</p>}
            {lines.length > 0 && <ul className="cc-divided">
              {lines.map((one) => (
                <li key={one.key}><div role="group" aria-label={one.description}>
                  <p className="cc-row"><strong>{one.description}</strong><span className="cc-amount">{money(Number(lineTotal(costOf(one))))}</span></p>
                  <div className="cc-pair">
                    <TextField label={`Cantidad, ${one.unit}`} inputMode="decimal" autoComplete="off" value={one.quantity} onChange={(event) => change(one.key, { quantity: event.target.value })} />
                    <TextField label="Costo" inputMode="decimal" autoComplete="off" value={one.cost} error={centsOf(one.cost) === undefined ? 'Escribe el costo.' : undefined} onChange={(event) => change(one.key, { cost: event.target.value })} />
                  </div>
                  <Button variant="tertiary" onClick={() => setLines((all) => all.filter(({ key }) => key !== one.key))}>Quitar {one.description}</Button>
                </div></li>
              ))}
            </ul>}
            <Button variant="secondary" onClick={() => setStep('add')}>Agregar costo</Button>
          </section>
        </div>
      </div>
      {step === 'add' && <AddCost onClose={() => setStep(undefined)} onAdd={(line) => { setLines((all) => [...all, line]); setStep(undefined); }} />}
      {step === 'save' && (
        <Save
          simulation={simulation} onClose={() => setStep(undefined)} onSaved={onSaved} onReload={onReload}
          body={{ price_cents, target_margin: rate, items: lines.map((one) => ({ description: one.description, unit: one.unit, ...costOf(one) })) }}
        />
      )}
    </>
  );
}

const units = ['pza', 'jornal', 'viaje', 'm²', 'm³', 'bulto'];
function AddCost({ onAdd, onClose }: { onAdd: (line: Line) => void; onClose: () => void }) {
  const [unit, setUnit] = useState('pza');
  const [errors, setErrors] = useState<Record<string, string>>({});
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const said = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    const [description, quantity, cost] = [said.description?.trim() ?? '', said.quantity ?? '', said.cost ?? ''];
    const wrong = {
      ...(!description && { description: 'Escribe el concepto.' }), ...((!amount.test(clean(quantity)) || Number(clean(quantity)) === 0) && { quantity: 'Escribe una cantidad mayor a cero.' }),
      ...(!unit.trim() && { unit: 'Escribe la unidad.' }), ...(centsOf(cost) === undefined && { cost: 'Escribe el costo.' }),
    };
    setErrors(wrong);
    if (Object.keys(wrong).length === 0) onAdd({ key: crypto.randomUUID(), description, unit: unit.trim(), quantity, cost });
  }
  return (
    <Sheet open side title="Agregar costo" onClose={onClose}>
      <form className="cc-form" onSubmit={submit} noValidate>
        <TextField label="Concepto" name="description" maxLength={200} autoComplete="off" error={errors.description} />
        <div className="cc-row" role="group" aria-label="Unidades comunes">{units.map((one) => <button key={one} type="button" className="cc-pill" aria-pressed={unit === one} onClick={() => setUnit(one)}>{one}</button>)}</div>
        <div className="cc-pair">
          <TextField label="Unidad" value={unit} maxLength={20} autoComplete="off" error={errors.unit} onChange={(event) => setUnit(event.target.value)} />
          <TextField label="Cantidad" name="quantity" inputMode="decimal" autoComplete="off" error={errors.quantity} />
        </div>
        <TextField label="Costo unitario" name="cost" inputMode="decimal" autoComplete="off" error={errors.cost} />
        <div className="cc-row"><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button type="submit">Agregar</Button></div>
      </form>
    </Sheet>
  );
}

function Save({ simulation, body, onClose, onSaved, onReload }: Props & { body: object; onClose: () => void }) {
  const { busy, problem, send } = useSend();
  const [newId] = useState(() => crypto.randomUUID());
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { name, description } = Object.fromEntries(new FormData(event.currentTarget));
    const id = simulation?.id ?? newId;
    const whole = { ...body, name, description };
    if (await (simulation ? send('PATCH', `/api/simulations/${id}`, { ...whole, version: simulation.version }) : send('POST', '/api/simulations', { ...whole, id }))) { onClose(); onSaved(id); }
  }
  const { fields = {} } = problem ?? {};
  return (
    <Sheet open title="Guardar simulación" onClose={() => { if (!busy) onClose(); }}>
      <form className="cc-form" onSubmit={submit} noValidate>
        {problem && <Alert tone="error" action={problem.code === 'VERSION_CONFLICT' && onReload && <Button variant="tertiary" onClick={onReload}>Ver los datos actuales</Button>}>{Object.values(fields).find((one) => one !== fields.name) ?? problem.message}</Alert>}
        <TextField label="Nombre" name="name" maxLength={200} autoComplete="off" defaultValue={simulation?.name ?? ''} error={fields.name} />
        <TextField label="Nota (opcional)" name="description" maxLength={500} defaultValue={simulation?.description ?? ''} />
        <p className="cc-note">Podrás compararla con otras. Tu cliente no la ve.</p>
        <div className="cc-row"><Button variant="secondary" disabled={busy} onClick={onClose}>Cancelar</Button><Button type="submit" busy={busy}>Guardar</Button></div>
      </form>
    </Sheet>
  );
}
