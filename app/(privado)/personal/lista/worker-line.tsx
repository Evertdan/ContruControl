import { useState } from 'react';
import { SelectField, TextField } from '@/components/ui/field';
import type { DayFraction } from '@/core/people/domain/attendance';
import { workerStatuses } from '@/core/people/domain/worker';
import type { Line } from '@/lib/offline/attendance';

export type Choice = { day_fraction: DayFraction; overtime_hours: string; budget_category_id: string | null };
type Props = { line: Line; choice?: Choice; error?: string; categories: { id: string; name: string }[]; onChange: (choice: Choice) => void };

export const days = [['1', 'Completo', 'success'], ['0.5', 'Medio', 'warning'], ['0', 'Falta', 'error']] as const;

/** One touch for each person. What few need, the extra hours and the category of the work, stays folded. */
export function WorkerLine({ line: { employee_id: id, name, category, pays_overtime, status = 'active', is_paid }, choice, error, categories, onChange }: Props) {
  const [isOpen, setIsOpen] = useState(Boolean(choice && (Number(choice.overtime_hours) > 0 || choice.budget_category_id)));
  const canHaveMore = choice && choice.day_fraction !== '0' && !is_paid && (pays_overtime || categories.length > 0);
  const work = status === 'active' ? category : `${category} · ${workerStatuses[status].toLowerCase()}`;
  return (
    <li className="cc-day">
      <div className="cc-day__name"><strong id={`name-${id}`}>{name}</strong><span className="cc-note">{is_paid ? 'Ya está pagado' : work}</span></div>
      <div className="cc-day__choices" role="group" aria-labelledby={`name-${id}`}>
        {days.map(([value, label, tone]) => {
          const isChosen = choice?.day_fraction === value;
          return <button key={value} type="button" disabled={is_paid} className={isChosen ? `cc-tone--${tone}` : undefined} aria-pressed={isChosen} onClick={() => onChange({ overtime_hours: '0', budget_category_id: null, ...choice, day_fraction: value, ...(value === '0' && { overtime_hours: '0' }) })}>{label}</button>;
        })}
      </div>
      {error && <p className="cc-field__error" role="alert">{error}</p>}
      {canHaveMore && (
        <details open={isOpen} onToggle={(event) => setIsOpen(event.currentTarget.open)}>
          <summary>{pays_overtime ? 'Horas extra y partida' : 'Partida'}</summary>
          <div className="cc-pair">
            {pays_overtime && <TextField label="Horas extra" inputMode="decimal" value={choice.overtime_hours} onChange={(event) => onChange({ ...choice, overtime_hours: event.target.value })} />}
            {categories.length > 0 && (
              <SelectField label="Partida (opcional)" value={choice.budget_category_id ?? ''} onChange={(event) => onChange({ ...choice, budget_category_id: event.target.value || null })}>
                <option value="">Sin partida</option>
                {categories.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
              </SelectField>
            )}
          </div>
        </details>
      )}
    </li>
  );
}
