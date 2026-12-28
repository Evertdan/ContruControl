'use client';
import { type FormEvent, useState } from 'react';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { calendarPeriod, monthPeriod, type Period, previousPeriod } from '@/core/finance/domain/period';
import { periodName } from '@/core/finance/domain/period-name';

const options = [['month', 'Este mes'], ['before', 'Mes anterior'], ['year', 'Este año'], ['other', 'Otro']] as const;
type Option = (typeof options)[number][0];

const known = (option: Exclude<Option, 'other'>, today: string): Period => (option === 'year' ? calendarPeriod('year', today) : option === 'month' ? monthPeriod(today) : previousPeriod(monthPeriod(today)));
const isSame = (one: Period, other: Period) => one.from === other.from && one.to === other.to;

/** "Enero 2026", for a title. */
export function periodTitle(period: Period): string {
  const name = periodName(period).replace(/^del? /, '');
  return name.charAt(0).toUpperCase() + name.slice(1);
}

type Props = { period: Period; today: string; onChange: (period: Period) => void; onClose: () => void };
export function ChoosePeriod({ period, today, onChange, onClose }: Props) {
  const [chosen, setChosen] = useState<Option>(() => (['month', 'before', 'year'] as const).find((one) => isSame(known(one, today), period)) ?? 'other');
  const [error, setError] = useState<string>();
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (chosen !== 'other') return onChange(known(chosen, today));
    const { from, to } = Object.fromEntries(new FormData(event.currentTarget)) as Period;
    if (!from || !to) return setError('Elige las dos fechas.');
    if (from > to) return setError('La fecha final debe ser igual o posterior a la inicial.');
    onChange({ from, to });
  }
  return (
    <Sheet open title="Elegir periodo" onClose={onClose}>
      <form className="cc-form" onSubmit={submit} noValidate>
        <fieldset className="cc-choices">
          <legend>Periodo</legend>
          <div className="cc-options">
            {options.map(([value, label]) => <label key={value} className="cc-choice"><input type="radio" name="period" checked={chosen === value} onChange={() => { setChosen(value); setError(undefined); }} />{label}</label>)}
          </div>
        </fieldset>
        {chosen === 'other' && (
          <div className="cc-pair">
            <TextField label="Desde" type="date" name="from" defaultValue={period.from} />
            <TextField label="Hasta" type="date" name="to" defaultValue={period.to} error={error} />
          </div>
        )}
        <Button type="submit">Aplicar</Button>
      </form>
    </Sheet>
  );
}
