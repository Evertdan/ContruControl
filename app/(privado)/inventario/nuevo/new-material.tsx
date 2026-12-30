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
  return (
    <Screen title="Agregar material" back="/inventario" needs="material.write">
      {!saved ? <Form onSaved={setSaved} /> : (
        <StatePanel icon="check" title="Material guardado" detail={hasPhotos ? `${saved.name} ya tiene sus fotos.` : `Si quieres, agrega una foto de ${saved.name} para reconocerlo.`}>
          {!hasPhotos && <AddPhotos owner={{ material_id: saved.id }} onDone={() => setHasPhotos(true)} />}
          <Link className="cc-btn cc-btn--primary" href={`/inventario/${saved.id}`}>Ver material</Link>
        </StatePanel>
      )}
    </Screen>
  );
}

function Form({ onSaved }: { onSaved: (one: { id: string; name: string }) => void }) {
  const { busy, problem, send } = useSend();
  const [id] = useState(() => crypto.randomUUID());
  const places = useOwnPlaces();
  const [place, setPlace] = useState('');
  const [wrong, setWrong] = useState<string>();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const { name, unit, category, quantity, cost, minimum } = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    const cents = cost ? centsOf(cost) : 0;
    setWrong(cents === undefined ? 'Escribe el costo con números.' : undefined);
    if (cents === undefined) return;
    const start = place ? { location_id: place, quantity: numberText(quantity ?? '') || '0', unit_cost_cents: cents, minimum_quantity: numberText(minimum ?? '') || null } : null;
    if (await send('POST', '/api/materials', { id, name, unit, category, start })) onSaved({ id, name: name! });
  }
  const { fields = {} } = problem ?? {};
  const of = (field: string) => fields[`start.${field}`] ?? fields[field];
  return (
    <form className="cc-form" onSubmit={submit} noValidate>
      {problem && <Alert tone="error">{problem.message}</Alert>}
      <TextField label="Material" name="name" maxLength={200} error={fields.name} />
      <TextField label="Unidad" name="unit" maxLength={20} hint="Por ejemplo: bulto, m³ o pza." error={fields.unit} />
      <TextField label="Categoría (opcional)" name="category" maxLength={100} error={fields.category} />
      <SelectField label="Está en" value={place} error={of('location_id')} hint="Si ya tienes en existencia o quieres avisos." onChange={(event) => setPlace(event.target.value)}>
        <option value="">Aún no hay</option>
        {places.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
      </SelectField>
      {place && (
        <>
          <div className="cc-pair">
            <TextField label="Cantidad" name="quantity" inputMode="decimal" autoComplete="off" error={of('quantity')} />
            <TextField label="Costo unitario" name="cost" inputMode="decimal" autoComplete="off" error={wrong ?? of('unit_cost_cents')} />
          </div>
          <TextField label="Mínimo (opcional)" name="minimum" inputMode="decimal" autoComplete="off" hint="Avisamos cuando quede esa cantidad o menos." error={of('minimum_quantity')} />
        </>
      )}
      <Button type="submit" busy={busy}>Guardar material</Button>
    </form>
  );
}
