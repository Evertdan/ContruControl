'use client';
import { useId } from 'react';
import { Icon } from './icon';

type Props = { label: string; hint?: string; /** Beside the number, with the label only for who listens to the screen. */ unit?: string; value: string; error?: string; onChange: (value: string) => void; /** What each button does with what is written. */ onStep: (direction: 1 | -1) => void };

/** A number with buttons to change it with the thumb. It can also be written. */
export function Stepper({ label, hint, unit, value, error, onChange, onStep }: Props) {
  const id = useId();
  return (
    <div className="cc-field">
      <div className="cc-stepper">
        <label htmlFor={id} className={unit && 'cc-hidden'}>{label}{hint && <span id={`${id}-hint`} className="cc-note cc-block">{hint}</span>}</label>
        <div>
          <button type="button" className="cc-btn cc-btn--icon" aria-label={`Restar ${label.toLowerCase()}`} onClick={() => onStep(-1)}><Icon name="minus" /></button>
          <input id={id} className="cc-control" inputMode="decimal" autoComplete="off" value={value} aria-invalid={Boolean(error)} aria-describedby={`${id}-error`} onChange={(event) => onChange(event.target.value)} />
          <button type="button" className="cc-btn cc-btn--icon" aria-label={`Sumar ${label.toLowerCase()}`} onClick={() => onStep(1)}><Icon name="add" /></button>
          {unit && <span>{unit}</span>}
        </div>
      </div>
      <p id={`${id}-error`} className="cc-field__error" aria-live="polite">{error}</p>
    </div>
  );
}
