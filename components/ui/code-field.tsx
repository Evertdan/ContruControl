'use client';
import { useId, useState } from 'react';
import { Icon } from './icon';

/** Six boxes to look at and one field to write, so pasting and the suggestion of the phone fill them all. */
export function CodeField({ error }: { error?: string }) {
  const id = useId();
  const [code, setCode] = useState('');
  return (
    <div className="cc-field">
      <div className="cc-code">
        <input name="code" aria-label="Código de 6 dígitos" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} aria-invalid={Boolean(error)} aria-describedby={error && id} />
        {Array.from({ length: 6 }, (_, place) => <span key={place} aria-hidden="true" data-next={place === Math.min(code.length, 5) || undefined}>{code[place]}</span>)}
      </div>
      <p id={id} className="cc-field__error" aria-live="polite">{error && <><Icon name="warning" />{error}</>}</p>
    </div>
  );
}
