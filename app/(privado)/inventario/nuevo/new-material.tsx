'use client';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { Screen } from '@/components/navigation/screen';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField, TextField } from '@/components/ui/field';
import { StatePanel } from '@/components/ui/states';
import { useSend } from '@/components/use-send';
import { centsOf } from '@/core/shared/money';
import { numberText } from '@/core/shared/number';
import { useOwnPlaces } from '../own-places';
import { AddPhotos } from '../photos';

/** A material, with what there already is of it in one place. */
export function NewMaterial() {
  const [saved, setSaved] = useState<{ id: string; name: string }>();
  const [hasPhotos, setHasPhotos] = useState(false);
  const sending = useSend();
  return (
    <Screen title="Agregar material" back="/inventario" needs="material.write" footer={!saved && <Button type="submit" form="material" busy={sending.busy}>Guardar material</Button>}>
      {!saved ? <div className="cc-desktop-card"><Form sending={sending} onSaved={setSaved} /></div> : (
        <StatePanel icon="check" title="Material guardado" detail={hasPhotos ? `${saved.name} ya tiene sus fotos.` : `Si quieres, agrega una foto de ${saved.name} para reconocerlo.`}>
          <div className="cc-saved">
            {!hasPhotos && <AddPhotos owner={{ material_id: saved.id }} onDone={() => setHasPhotos(true)} />}
            <Link className="cc-btn cc-btn--primary" href={`/inventario/${saved.id}`}>Ver material</Link>
          </div>
        </StatePanel>
      )}
    </Screen>
  );
}

function Form({ sending: { busy, problem, send }, onSaved }: { sending: ReturnType<typeof useSend>; onSaved: (one: { id: string; name: string }) => void }) {
  const [id] = useState(() => crypto.randomUUID());
  const places = useOwnPlaces();
  const [place, setPlace] = useState('');
  const [wrong, setWrong] = useState<string>();
  const [unanswered, setUnanswered] = useState(false);
  const kind = places.find((one) => one.id === place)?.kind;
  /** The kind of place that the server answered about. */
  const [sentKind, setSentKind] = useState(kind);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const { name, unit, category, quantity, cost, minimum, paid, tax } = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    const cents = cost ? centsOf(cost) : 0;
    const isUnanswered = Boolean(place && cents && !tax);
    setWrong(cents === undefined ? 'Escribe el costo con números.' : undefined);
    setUnanswered(isUnanswered);
    if (cents === undefined || isUnanswered) return;
    const start = place ? { location_id: place, quantity: numberText(quantity ?? '') || '0', unit_cost_cents: cents, minimum_quantity: numberText(minimum ?? '') || null, is_in_costs: paid ? paid === 'yes' : null, is_tax_included: cents ? tax === 'yes' : null } : null;
    setSentKind(kind);
    if (await send('POST', '/api/materials', { id, name, unit, category, start })) onSaved({ id, name: name! });
  }
  // What only a project asks for is not wrong in another place.
  const isLeft = sentKind === 'project' && kind !== 'project';
  const fields = Object.fromEntries(Object.entries(problem?.fields ?? {}).filter(([name]) => !isLeft || !['start.unit_cost_cents', 'start.is_in_costs'].includes(name)));
  const isSolved = isLeft && problem?.code === 'VALIDATION_FAILED' && Object.keys(fields).length === 0;
  const of = (field: string) => fields[`start.${field}`] ?? fields[field];
  return (
    <form id="material" className="cc-form" onSubmit={submit} noValidate>
      {problem && !isSolved && <Alert tone="error">{problem.message}</Alert>}
      <TextField label="Material" name="name" maxLength={200} error={fields.name} />
      <div className={`cc-pair cc-pair--top${place ? ' cc-pair--short' : ''}`}>
        <TextField label="Unidad" name="unit" maxLength={20} hint="Por ejemplo: bulto, m³ o pza." error={fields.unit} />
        {place && <TextField label={kind === 'warehouse' ? 'Mínimo en bodega' : 'Mínimo en obra'} name="minimum" inputMode="decimal" autoComplete="off" hint="Avisamos cuando quede esa cantidad o menos." error={of('minimum_quantity')} />}
      </div>
      <SelectField label="Está en" value={place} error={of('location_id')} hint="Si ya tienes en existencia o quieres avisos." onChange={(event) => setPlace(event.target.value)}>
        <option value="">Aún no hay</option>
        {places.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
      </SelectField>
      {place && (
        <div className="cc-pair cc-pair--short cc-pair--top">
          <TextField label="Cantidad" name="quantity" inputMode="decimal" autoComplete="off" error={of('quantity')} />
          <TextField label="Costo unitario" name="cost" inputMode="decimal" autoComplete="off" error={wrong ?? of('unit_cost_cents')} />
        </div>
      )}
      {place && (
        <fieldset className="cc-choices">
          <legend>¿El costo unitario incluye IVA?</legend>
          <div className="cc-options cc-options--two">
            <label className="cc-choice"><input type="radio" name="tax" value="yes" onChange={() => setUnanswered(false)} />Sí, ya lo incluye</label>
            <label className="cc-choice"><input type="radio" name="tax" value="no" onChange={() => setUnanswered(false)} />No, es sin IVA</label>
          </div>
          {unanswered && <p className="cc-field__error" role="alert">Di si el costo incluye IVA.</p>}
        </fieldset>
      )}
      {kind === 'project' && (
        <fieldset className="cc-choices">
          <legend>¿Este material ya está en los gastos de la obra?</legend>
          <div className="cc-options cc-options--two">
            <label className="cc-choice"><input type="radio" name="paid" value="yes" />Sí</label>
            <label className="cc-choice"><input type="radio" name="paid" value="no" />No</label>
          </div>
          {of('is_in_costs') && <p className="cc-field__error" role="alert">{of('is_in_costs')}</p>}
        </fieldset>
      )}
      <TextField label="Categoría (opcional)" name="category" maxLength={100} error={fields.category} />
      <div className="cc-only-desktop">
        <div className="cc-row cc-row--fill">
          <Link className="cc-btn cc-btn--secondary" href="/inventario">Cancelar</Link>
          <Button type="submit" busy={busy}>Guardar material</Button>
        </div>
      </div>
    </form>
  );
}
