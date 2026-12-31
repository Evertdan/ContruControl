'use client';
import { useState } from 'react';
import { SelectField } from '@/components/ui/field';
import { useAskedId } from '@/components/use-asked-id';
import { Capture, type Machine } from '../capture';
import { Fuel } from './fuel';
import { Hours } from './hours';

/** The work of a machine, or its fuel. */
export function Work() {
  return <Capture title="Uso y combustible" saved="Uso registrado">{(props) => <Choose {...props} />}</Capture>;
}

type Props = { machines: Machine[]; chosen: string; onSaved: (operation: string) => void; footer: HTMLElement | null; back: string };

function Choose({ machines, chosen, onSaved, footer, back }: Props) {
  const [id, setId] = useState(chosen || (machines.length === 1 ? machines[0]!.id : ''));
  const asked = useAskedId('registro');
  const [kind, setKind] = useState<'usage' | 'fuel'>(asked === 'combustible' ? 'fuel' : 'usage');
  const machine = machines.find((one) => one.id === id);
  return (
    <div className="cc-form cc-record">
      {!chosen && (
        <SelectField label="Equipo" value={id} onChange={(event) => setId(event.target.value)}>
          <option value="">Elige uno</option>
          {machines.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
        </SelectField>
      )}
      <fieldset className="cc-choices">
        <legend>¿Qué registras?</legend>
        <div className="cc-options cc-options--two">
          <label className="cc-choice"><input type="radio" name="kind" checked={kind === 'usage'} onChange={() => setKind('usage')} />Horas de uso</label>
          <label className="cc-choice"><input type="radio" name="kind" checked={kind === 'fuel'} onChange={() => setKind('fuel')} />Combustible</label>
        </div>
      </fieldset>
      {machine && (kind === 'usage' ? <Hours key={id} machine={machine} onSaved={onSaved} footer={footer} back={back} /> : <Fuel key={id} machine={machine} footer={footer} back={back} />)}
    </div>
  );
}
