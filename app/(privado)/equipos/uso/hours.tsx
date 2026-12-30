'use client';
import { type FormEvent, useState } from 'react';
import { PickPhotos } from '@/components/files/pick-photos';
import { useOffline } from '@/components/offline/sync';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/field';
import { todayIn } from '@/core/shared/dates';
import { dec, decimalText, usageCharge } from '@/core/shared/money';
import { numberText } from '@/core/shared/number';
import { captureUse } from '@/lib/offline/equipment';
import type { Prepared } from '@/lib/offline/photos';
import { money } from '../../finanzas/movement-status';
import type { Machine } from '../capture';
import { meterOf } from '../equipment';
import { ProjectLine } from './project-line';

const amount = /^\d{1,9}(\.\d{1,2})?$/;
const charge = (base: number, hours: string) => money(Number(usageCharge({ ownership: 'owned', base: BigInt(base) }, hours)));
const clean = (text: string) => numberText(text.trim());

/** Hours of work, also without a signal. The project pays only the base of the machine. */
export function Hours({ machine, onSaved }: { machine: Machine; onSaved: (operation: string) => void }) {
  const { store, syncNow } = useOffline();
  const [today] = useState(() => todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone, new Date()));
  const [[projectId, lineId], setPlace] = useState<[string, string]>([machine.project_id ?? '', '']);
  const [said, setSaid] = useState({ start: machine.meter_value, end: '', hours: '', day: today });
  const [files, setFiles] = useState<Prepared[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isBusy, setIsBusy] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const isKm = machine.meter_unit === 'km';
  const [start, end] = [clean(said.start), clean(said.end)];
  const isForward = amount.test(start) && amount.test(end) && dec(end) > dec(start);
  const hours = isKm ? (amount.test(clean(said.hours)) ? clean(said.hours) : undefined) : isForward ? decimalText(dec(end) - dec(start)) : undefined;
  const base = machine.hourly_cost?.base_cents;
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (isBusy || !store) return;
    const wrong = {
      ...((!amount.test(start) || dec(start) < dec(machine.meter_value)) && { start: `El contador ya marcaba ${meterOf(machine.meter_value, machine)}.` }), ...(!isForward && { end: 'Debe marcar más que al empezar.' }),
      ...(isKm && !(hours && dec(hours) > 0n) && { hours: 'Escribe cuántas horas trabajó.' }), ...((!said.day || said.day > today) && { day: 'Elige una fecha que ya pasó.' }),
    };
    setErrors(wrong);
    if (Object.keys(wrong).length > 0) return;
    setIsBusy(true);
    setHasFailed(false);
    try {
      const operation = await captureUse(store, { equipment_id: machine.id, meter_start: start, meter_value: end, ...(isKm && { hours: hours! }), occurred_on: said.day, project_id: projectId || null, budget_category_id: lineId || null }, files);
      syncNow();
      onSaved(operation);
    } catch {
      setHasFailed(true);
      setIsBusy(false);
    }
  }
  const field = (name: keyof typeof said) => ({ value: said[name], error: errors[name], onChange: (event: { target: { value: string } }) => setSaid((before) => ({ ...before, [name]: event.target.value })) });
  return (
    <form className="cc-form" onSubmit={submit} noValidate>
      {hasFailed && <Alert tone="error">No pudimos guardarlo en este dispositivo. Libera espacio e intenta de nuevo.</Alert>}
      <ProjectLine projectId={projectId} lineId={lineId} onChange={(project, line) => setPlace([project, line])} />
      <div className="cc-pair">
        <TextField label="Contador inicial" inputMode="decimal" autoComplete="off" {...field('start')} />
        <TextField label="Contador final" inputMode="decimal" autoComplete="off" {...field('end')} />
      </div>
      {isKm && <TextField label="Horas que trabajó" inputMode="decimal" autoComplete="off" {...field('hours')} />}
      <TextField label="Fecha" type="date" max={today} {...field('day')} />
      {hours && !isKm && base === undefined && <Alert tone="info">Trabajó {hours} h.</Alert>}
      {hours && base !== undefined && (
        <Alert tone="info">
          {base === null ? 'Este equipo no tiene costo por hora: el uso no carga nada.'
            : machine.ownership === 'rented' ? 'Es rentado: el uso no carga nada a la obra. Su renta se registra como gasto.'
            : !projectId ? <>{hours} h × {money(base)} = <strong>{charge(base, hours)}</strong>. Sin obra, no se carga a ninguna.</>
            : <>{hours} h × {money(base)}. Cargo a la obra: <strong>{charge(base, hours)}</strong>. Solo el equipo: el operador se carga en la prenómina y el diésel, al registrarlo.</>}
        </Alert>
      )}
      <PickPhotos opener="Agregar fotos" most={3} files={files} disabled={isBusy} onChange={setFiles} />
      <Button type="submit" busy={isBusy}>Guardar uso</Button>
    </form>
  );
}
