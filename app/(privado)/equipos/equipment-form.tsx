'use client';
import { type ComponentProps, type FormEvent, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField, TextField } from '@/components/ui/field';
import { useLoad } from '@/components/use-load';
import { useSend } from '@/components/use-send';
import { centsOf, hourlyCost } from '@/core/shared/money';
import { numberText } from '@/core/shared/number';
import { money } from '../finanzas/movement-status';
import { type Equipment, perHour } from './equipment';

type Operator = { id: string; name: string; daily_wage_cents?: number; work_hours: string };
type Said = Record<'name' | 'monthly_cost' | 'monthly_hours' | 'fuel_liters_per_hour' | 'fuel_price' | 'maintenance_interval' | 'meter_value' | 'operator_employee_id' | 'project_id', string>;
const pesos = (cents: number | undefined) => (cents === undefined ? '' : (cents / 100).toFixed(2));
/** What is written as a number. Empty when it is not one. */
const plainNumber = (text: string) => { const clean = numberText(text).trim(); return /^\d+(\.\d{1,6})?$/.test(clean) ? clean : ''; };

/** The projects that are active. `empty` is what it says without one. */
export function ProjectField({ empty = 'Sin obra', ...props }: Omit<ComponentProps<typeof SelectField>, 'children'> & { empty?: string }) {
  const projects = useLoad<{ data: { id: string; name: string }[] }>('/api/projects?status=active&limit=100').data?.data ?? [];
  return (
    <SelectField {...props}>
      <option value="">{empty}</option>
      {projects.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
    </SelectField>
  );
}

/** The data of a machine. Its meter and its place are only asked at the start: later its uses and assignments change them. */
export function EquipmentForm({ equipment, onDone, onReload }: { equipment?: Equipment; onDone: (id: string) => void; onReload?: () => void }) {
  const { busy, problem, send } = useSend();
  const [newId] = useState(() => crypto.randomUUID());
  const people = useLoad<{ data: Operator[] }>('/api/employees?limit=100').data?.data ?? [];
  const [ownership, setOwnership] = useState<Equipment['ownership']>(equipment?.ownership ?? 'owned');
  const [unit, setUnit] = useState<Equipment['meter_unit']>(equipment?.meter_unit ?? 'hours');
  const [kind, setKind] = useState<Equipment['kind']>();
  const [said, setSaid] = useState<Said>({
    name: equipment?.name ?? '', monthly_cost: pesos(equipment?.monthly_cost_cents), monthly_hours: equipment?.monthly_hours ?? '', fuel_liters_per_hour: equipment?.fuel_liters_per_hour ?? '', fuel_price: pesos(equipment?.fuel_price_cents),
    maintenance_interval: equipment?.maintenance_interval ?? '', meter_value: '', operator_employee_id: equipment?.operator_employee_id ?? '', project_id: '',
  });
  const [wrong, setWrong] = useState<Record<string, string>>({});
  const errors = { ...problem?.fields, ...wrong };
  const field = (name: keyof Said) => ({ value: said[name], onChange: ({ target }: { target: { value: string } }) => setSaid((before) => ({ ...before, [name]: target.value })) });
  const operator = people.find(({ id }) => id === said.operator_employee_id);
  // One that is not in the list keeps the cost unknown, rather than wrong.
  const isKnown = !said.operator_employee_id || operator?.daily_wage_cents !== undefined;
  const cost = hourlyCost({ monthlyCost: BigInt(centsOf(said.monthly_cost) ?? 0), monthlyHours: plainNumber(said.monthly_hours) || '0', litersPerHour: plainNumber(said.fuel_liters_per_hour) || '0', fuelPrice: BigInt(centsOf(said.fuel_price) ?? 0), wage: BigInt(operator?.daily_wage_cents ?? 0), workHours: operator?.work_hours ?? '8' });
  const chosenKind = kind ?? equipment?.kind ?? (unit === 'km' ? 'vehicle' : 'machinery');
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    // Empty means that it does not have it: a machine without fuel, or without known hours.
    const [monthly_cost_cents, fuel_price_cents] = [centsOf(said.monthly_cost || '0'), centsOf(said.fuel_price || '0')];
    const missing = { ...(monthly_cost_cents === undefined && { monthly_cost_cents: 'Escribe el costo con números.' }), ...(fuel_price_cents === undefined && { fuel_price_cents: 'Escribe el precio con números.' }) };
    setWrong(missing);
    if (Object.keys(missing).length > 0) return;
    const body = {
      name: said.name, kind: chosenKind, ownership, monthly_cost_cents, fuel_price_cents, monthly_hours: numberText(said.monthly_hours) || '0', fuel_liters_per_hour: numberText(said.fuel_liters_per_hour) || '0',
      maintenance_interval: numberText(said.maintenance_interval), operator_employee_id: said.operator_employee_id || null,
    };
    const id = equipment?.id ?? newId;
    if (await (equipment ? send('PATCH', `/api/equipment/${id}`, { ...body, version: equipment.version }) : send('POST', '/api/equipment', { ...body, id, meter_unit: unit, meter_value: numberText(said.meter_value), project_id: said.project_id || null }))) onDone(id);
  }
  const choice = <Value extends string>(legend: string, name: string, chosen: Value, choose: (value: Value) => void, options: [Value, string][]) => (
    <fieldset className="cc-choices">
      <legend>{legend}</legend>
      <div className="cc-options">{options.map(([value, label]) => <label key={value} className="cc-choice"><input type="radio" name={name} checked={chosen === value} onChange={() => choose(value)} />{label}</label>)}</div>
    </fieldset>
  );
  return (
    <form className="cc-form" onSubmit={submit} noValidate>
      {problem && <Alert tone="error" action={problem.code === 'VERSION_CONFLICT' && onReload && <Button variant="tertiary" onClick={onReload}>Ver los datos actuales</Button>}>{problem.message}</Alert>}
      <TextField label="Nombre" maxLength={200} {...field('name')} error={errors.name} />
      {choice('Es', 'ownership', ownership, setOwnership, [['owned', 'Propio'], ['rented', 'Rentado']])}
      {!equipment && (
        <div className="cc-pair cc-pair--short">
          <SelectField label="Se mide en" value={unit} onChange={(event) => setUnit(event.target.value as Equipment['meter_unit'])}>
            <option value="hours">Horas</option>
            <option value="km">Kilómetros</option>
          </SelectField>
          <TextField label="Contador actual" inputMode="decimal" {...field('meter_value')} error={errors.meter_value} />
        </div>
      )}
      <div className="cc-pair cc-pair--short">
        <SelectField label="Tipo" value={chosenKind} onChange={(event) => setKind(event.target.value as Equipment['kind'])}>
          <option value="machinery">Maquinaria</option>
          <option value="vehicle">Vehículo</option>
        </SelectField>
        <TextField label={`Servicio cada, ${unit === 'km' ? 'km' : 'horas'}`} inputMode="decimal" {...field('maintenance_interval')} error={errors.maintenance_interval} />
      </div>
      <div className="cc-pair cc-pair--short">
        <TextField label="Costo al mes" inputMode="decimal" {...field('monthly_cost')} error={errors.monthly_cost_cents} />
        <TextField label="Horas al mes" inputMode="decimal" {...field('monthly_hours')} error={errors.monthly_hours} />
      </div>
      <div className="cc-pair cc-pair--short">
        <TextField label="Litros por hora" inputMode="decimal" {...field('fuel_liters_per_hour')} error={errors.fuel_liters_per_hour} />
        <TextField label="Precio por litro" inputMode="decimal" {...field('fuel_price')} error={errors.fuel_price_cents} />
      </div>
      <div className="cc-pair">
        <SelectField label="Operador" {...field('operator_employee_id')} error={errors.operator_employee_id}>
          <option value="">Sin operador</option>
          {said.operator_employee_id && !operator && <option value={said.operator_employee_id}>{equipment?.operator ?? 'El actual'}</option>}
          {people.map(({ id, name, daily_wage_cents: wage }) => <option key={id} value={id}>{wage === undefined ? name : `${name} · ${money(wage)} al día`}</option>)}
        </SelectField>
        {!equipment && <ProjectField label="Está en" {...field('project_id')} error={errors.project_id} />}
      </div>
      <div className="cc-card" aria-live="polite">
        <dl className="cc-facts"><div className="cc-facts__total"><dt>Total por hora</dt><dd>{perHour(isKnown && cost.total !== null ? Number(cost.total) : null)}</dd></div></dl>
      </div>
      <Button type="submit" busy={busy}>{equipment ? 'Guardar cambios' : 'Guardar equipo'}</Button>
    </form>
  );
}
