'use client';
import { type FormEvent, type Ref, useImperativeHandle, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SelectField, TextField } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { Sheet } from '@/components/ui/sheet';
import { useSend } from '@/components/use-send';
import { centsOf } from '@/core/shared/money';
import { numberText } from '@/core/shared/number';
import { toPercent, toRate } from '@/core/shared/percent';
import { lineTotal, simulate } from '@/core/simulator/domain/simulate';
import { money } from '../finanzas/movement-status';
import { levels, marginOf, type WholeSimulation } from './simulation';

type Line = { key: string; description: string; unit: string; quantity: string; cost: string };
const amount = /^\d{1,10}(\.\d{1,4})?$/;
const clean = (text: string) => numberText(text.trim());
const pesos = (cents: number) => (cents / 100).toFixed(2);
/** What cannot be read is zero here: the screen then shows no result, and saving asks for it. */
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
      {/* The result goes first on a phone, and to the right on a desktop. */}
      <div className="cc-company">
        {/* A margin with a cost missing would look better than it is: nothing is shown until all of it can be read. */}
        {missing ? <div><Alert tone={isTried ? 'error' : 'warning'}>{missing}</Alert></div> : (
          <section className="cc-sim__result" aria-labelledby="result" aria-live="polite">
            <div className="cc-card cc-hero cc-section">
              <div>
                <h2 id="result" className="cc-sim__caption">Tu margen sobre venta</h2>
                <strong className="cc-sim__margin">{marginOf(result.margin_bp)}</strong>
                <Badge {...levels[result.level]}>{levels[result.level].label}</Badge>
              </div>
              <dl className="cc-facts">
                <div><dt>Precio</dt><dd>{money(price_cents)}</dd></div>
                <div><dt>Costo</dt><dd>{money(result.cost_cents)}</dd></div>
                <div className="cc-sim__profit"><dt>{result.profit_cents < 0 ? 'Pierdes' : 'Ganas'}</dt><dd>{money(Math.abs(result.profit_cents))}</dd></div>
              </dl>
            </div>
            <Alert tone={result.reaches_target ? 'success' : 'warning'}>{result.reaches_target ? 'Alcanzas el margen que buscas.' : `Para ganar ${target} % vende en ${money(result.suggested_price_cents)} o baja tu costo a ${money(result.max_cost_cents)}.`}</Alert>
          </section>
        )}
        <div className="cc-company__main">
          <div className="cc-sim__price">
            <h2 className="cc-only-desktop">Precio</h2>
            <div className="cc-pair cc-pair--short cc-pair--top">
              <TextField label="Precio de venta" inputMode="decimal" autoComplete="off" hint="Sin IVA." value={price} onChange={(event) => setPrice(event.target.value)} />
              <TextField label="Margen que buscas, %" inputMode="decimal" autoComplete="off" value={target} onChange={(event) => setTarget(event.target.value)} />
            </div>
          </div>
          <section className="cc-sim__costs" aria-labelledby="costs">
            <h2 id="costs">Tus costos</h2>
            {lines.length === 0 && <p className="cc-note cc-sim__lines">Agrega lo que te cuesta: mano de obra, materiales, fletes.</p>}
            {lines.length > 0 && <div className="cc-sim__lines">
              <div className="cc-sim__line cc-sim__head" aria-hidden="true"><span>Concepto</span><span>Cantidad</span><span>Unidad</span><span>Costo</span><span>Importe</span></div>
              <ul>
                {lines.map((one) => {
                  const isRead = amount.test(clean(one.quantity)) && centsOf(one.cost) !== undefined;
                  return (
                    <li key={one.key}><div className="cc-card cc-sim__line" role="group" aria-label={one.description}>
                      <strong>{one.description}</strong>
                      <TextField label={`Cantidad, ${one.unit}`} inputMode="decimal" autoComplete="off" value={one.quantity} onChange={(event) => change(one.key, { quantity: event.target.value })} />
                      <span className="cc-sim__unit">{one.unit}</span>
                      <TextField label="Costo" inputMode="decimal" autoComplete="off" value={one.cost} error={centsOf(one.cost) === undefined ? 'Escribe el costo.' : undefined} onChange={(event) => change(one.key, { cost: event.target.value })} />
                      <p className="cc-sim__total"><span>Importe</span> <strong>{isRead ? money(Number(lineTotal(costOf(one)))) : '—'}</strong></p>
                      <Button variant="icon" aria-label={`Quitar ${one.description}`} onClick={() => setLines((all) => all.filter(({ key }) => key !== one.key))}><Icon name="close" /></Button>
                    </div></li>
                  );
                })}
              </ul>
            </div>}
            <Button variant="secondary" className="cc-sim__add" onClick={() => setStep('add')}><Icon name="add" />Agregar costo</Button>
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
const other = 'Otra…';
function AddCost({ onAdd, onClose }: { onAdd: (line: Line) => void; onClose: () => void }) {
  const [choice, setChoice] = useState('pza');
  const [written, setWritten] = useState('');
  const unit = choice === other ? written : choice;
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
        <div className="cc-pair cc-pair--short cc-pair--top">
          <TextField label="Cantidad" name="quantity" inputMode="decimal" autoComplete="off" error={errors.quantity} />
          <SelectField label="Unidad" value={choice} onChange={(event) => setChoice(event.target.value)}>{[...units, other].map((one) => <option key={one}>{one}</option>)}</SelectField>
        </div>
        {choice === other && <TextField label="Otra unidad" value={written} maxLength={20} autoComplete="off" error={errors.unit} onChange={(event) => setWritten(event.target.value)} />}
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
        <Alert tone="info">Podrás compararla con otras. Tu cliente no la ve.</Alert>
        <div className="cc-row"><Button variant="secondary" disabled={busy} onClick={onClose}>Cancelar</Button><Button type="submit" busy={busy}>Guardar</Button></div>
      </form>
    </Sheet>
  );
}
