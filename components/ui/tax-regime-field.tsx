import { useState } from 'react';
import { regimesFor, type TaxRegime } from '@/core/shared/tax-regime';
import { SelectField } from './field';

type Props = { label: string; /** What is written now: it decides which regimes are offered. */ rfc: string; saved?: string | null; error?: string };

export function TaxRegimeField({ label, rfc, saved, error }: Props) {
  const offered = regimesFor(rfc);
  const option = ({ key, name }: TaxRegime) => <option key={key} value={key}>{key} · {name}</option>;
  // Before this list it was free text.
  const isText = saved && !/^\d{3}$/.test(saved);
  const [chosen, setChosen] = useState(saved ?? '');
  const regime = offered.find(({ key }) => key === chosen);
  // The field of a phone cuts a long name, so it is written whole under it. Who listens to the screen already heard it.
  const hint = <>{regime && <span className="cc-only-phone" aria-hidden="true">{regime.name}.</span>}Está en tu Constancia de Situación Fiscal.</>;
  return (
    <SelectField label={label} name="tax_regime" value={regime || (isText && chosen === saved) ? chosen : ''} onChange={(event) => setChosen(event.target.value)} error={error} hint={hint}>
      <option value="">Sin elegir</option>
      {isText && <option value={saved}>{saved}</option>}
      {offered.filter((one) => !one.isOther).map(option)}
      <optgroup label="Otro">{offered.filter((one) => one.isOther).map(option)}</optgroup>
    </SelectField>
  );
}
