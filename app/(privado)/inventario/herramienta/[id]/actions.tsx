'use client';
import { type FormEvent, type ReactNode, useState } from 'react';
import { useMember } from '@/components/navigation/member';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectField, TextAreaField, TextField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { useSend } from '@/components/use-send';
import { todayIn } from '@/core/shared/dates';
import { type Action, permissions } from '@/core/shared/permissions';
import { usePlaces } from '../../places';
import { reasons, type ToolStatus, type WholeTool } from '../tool';
import { ResponsibleField } from '../tool-form';
import { Rent } from './rent';

type Step = 'transfer' | 'arrive' | 'repair' | 'repaired' | 'rent' | 'return' | 'retire';
/** The table «Herramienta» of docs/08: what can be done in each state. */
const steps: { step: Step; label: string; needs: Action; from: ToolStatus[] }[] = [
  { step: 'transfer', label: 'Trasladar', needs: 'inventory.move', from: ['available', 'in_use'] },
  { step: 'arrive', label: 'Registrar llegada', needs: 'inventory.move', from: ['in_transit'] },
  { step: 'repaired', label: 'Ya quedó', needs: 'inventory.move', from: ['in_repair'] },
  { step: 'return', label: 'Registrar devolución', needs: 'inventory.adjust', from: ['rented'] },
  { step: 'rent', label: 'Rentar a un tercero', needs: 'inventory.adjust', from: ['available'] },
  { step: 'repair', label: 'Mandar a reparar', needs: 'inventory.move', from: ['available', 'in_use'] },
  { step: 'retire', label: 'Dar de baja', needs: 'inventory.adjust', from: ['available', 'in_use', 'in_repair', 'rented'] },
];

export function Actions({ tool, onChange }: { tool: WholeTool; onChange: () => void }) {
  const { organization: { role } } = useMember();
  const [step, setStep] = useState<Step>();
  const own = steps.filter(({ needs, from }) => permissions[needs][role] && from.includes(tool.status));
  const props = { tool, onClose: () => setStep(undefined), onDone: () => { setStep(undefined); onChange(); } };
  return (
    <>
      {own.length > 0 && <div className="cc-row">{own.map((one, place) => <Button key={one.step} variant={place === 0 ? 'primary' : one.step === 'retire' ? 'tertiary' : 'secondary'} onClick={() => setStep(one.step)}>{one.label}</Button>)}</div>}
      {step === 'rent' ? <Rent {...props} /> : step && <Change key={step} step={step} {...props} />}
    </>
  );
}

const titles: Record<Exclude<Step, 'rent'>, string> = { transfer: 'Trasladar', arrive: 'Registrar llegada', repair: 'Mandar a reparar', repaired: 'Ya quedó', return: 'Registrar devolución', retire: 'Dar de baja' };
export type StepProps = { tool: WholeTool; onClose: () => void; onDone: () => void };

/** One change of a piece. It carries the version that the person saw: if somebody moved it first, it says so. */
function Change({ step, tool, onClose, onDone }: StepProps & { step: Exclude<Step, 'rent'> }) {
  const { busy, problem, send } = useSend();
  const [id] = useState(() => crypto.randomUUID());
  const [today] = useState(() => todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone, new Date()));
  const places = usePlaces();
  const { fields = {} } = problem ?? {};
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const said = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    const [common, notes, responsible_employee_id] = [{ id, version: tool.version }, said.notes ?? '', said.responsible_employee_id || null];
    const body = {
      transfer: { type: 'transfer', to_location_id: said.to, responsible_employee_id, in_transit: Boolean(said.in_transit), notes }, arrive: { type: 'transfer', to_location_id: said.to, responsible_employee_id, in_transit: false, notes },
      repair: { type: 'repair', notes }, repaired: { type: 'repaired', to_location_id: said.to, notes }, retire: { type: 'retire', retire_reason: said.retire_reason, responsible_employee_id, notes },
      return: { to_location_id: said.to, returned_on: said.returned_on, needs_repair: Boolean(said.needs_repair), notes },
    }[step];
    if (await send('POST', `/api/assets/${tool.id}/${step === 'return' ? 'return' : 'events'}`, { ...common, ...body })) onDone();
  }
  const place = (label: string) => (
    <SelectField key={places.length > 0 ? 'ready' : 'waiting'} label={label} name="to" defaultValue={step === 'transfer' ? '' : (tool.location_id ?? '')} error={fields.to_location_id}>
      <option value="">Elige una</option>
      {places.map(({ id: one, name }) => <option key={one} value={one}>{name}</option>)}
    </SelectField>
  );
  const parts: Record<typeof step, ReactNode> = {
    transfer: <>{place('A')}<ResponsibleField defaultValue={tool.responsible_employee_id ?? ''} error={fields.responsible_employee_id} /><label className="cc-check"><input type="checkbox" name="in_transit" />Va en camino; registraré su llegada</label></>,
    arrive: <>{place('Llegó a')}<ResponsibleField defaultValue={tool.responsible_employee_id ?? ''} error={fields.responsible_employee_id} /></>,
    repair: <p>No se podrá usar ni rentar hasta que registres que ya quedó.</p>,
    repaired: place('Queda en'),
    return: <>{place('Queda en')}<TextField label="Regresó el" type="date" name="returned_on" max={today} defaultValue={today} error={fields.returned_on} /><label className="cc-check"><input type="checkbox" name="needs_repair" />Regresó dañada: hay que repararla</label></>,
    retire: (
      <>
        <p>{tool.name} dejará de contar en tu inventario. Su historial se conserva.</p>
        <fieldset className="cc-choices">
          <legend>Motivo</legend>
          <div className="cc-options">{Object.entries(reasons).map(([value, label]) => <label key={value} className="cc-choice"><input type="radio" name="retire_reason" value={value} />{label}</label>)}</div>
          {fields.retire_reason && <p className="cc-field__error">{fields.retire_reason}</p>}
        </fieldset>
        <ResponsibleField defaultValue={tool.responsible_employee_id ?? ''} error={fields.responsible_employee_id} />
      </>
    ),
  };
  const isOld = problem?.code === 'VERSION_CONFLICT' || problem?.code === 'INVALID_TRANSITION';
  return (
    <Sheet open title={titles[step]} onClose={() => { if (!busy) onClose(); }}>
      <form className="cc-form" onSubmit={submit} noValidate>
        {problem && <Alert tone="error" action={isOld && <Button variant="tertiary" onClick={onDone}>Ver los datos actuales</Button>}>{problem.message}</Alert>}
        {parts[step]}
        <TextAreaField label={step === 'repair' ? '¿Qué tiene?' : step === 'retire' ? 'Qué pasó' : 'Nota (opcional)'} name="notes" rows={2} maxLength={500} error={fields.notes} />
        <div className="cc-row">
          <Button variant="secondary" disabled={busy} onClick={onClose}>{step === 'retire' ? 'Conservar' : 'Cancelar'}</Button>
          <Button type="submit" variant={step === 'retire' ? 'danger' : 'primary'} busy={busy}>{step === 'retire' ? 'Dar de baja' : 'Registrar'}</Button>
        </div>
      </form>
    </Sheet>
  );
}
