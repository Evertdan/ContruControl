import { regimesFor, type TaxRegime } from '@/core/shared/tax-regime';
import { SelectField } from './field';

type Props = { label: string; /** What is written now: it decides which regimes are offered. */ rfc: string; saved?: string | null; error?: string };

export function TaxRegimeField({ label, rfc, saved, error }: Props) {
  const offered = regimesFor(rfc);
  const option = ({ key, name }: TaxRegime) => <option key={key} value={key}>{key} · {name}</option>;
  // Before this list it was free text.
  const isText = saved && !/^\d{3}$/.test(saved);
  return (
    <SelectField label={label} name="tax_regime" defaultValue={saved ?? ''} error={error} hint="Está en tu Constancia de Situación Fiscal.">
      <option value="">Sin elegir</option>
      {isText && <option value={saved}>{saved}</option>}
      {offered.filter((one) => !one.isOther).map(option)}
      <optgroup label="Otro">{offered.filter((one) => one.isOther).map(option)}</optgroup>
    </SelectField>
  );
}
