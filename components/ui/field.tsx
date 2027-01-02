'use client';
import { type ComponentProps, type ReactNode, useId } from 'react';
import { Icon } from './icon';

type Common = { label: string; error?: string; hint?: ReactNode };

function Frame({ id, label, error, hint, required, children }: Common & { id: string; required?: boolean; children: ReactNode }) {
  return (
    <div className="cc-field">
      <label htmlFor={id}>
        {label}
        {required && ' (obligatorio)'}
      </label>
      {children}
      {hint && <p id={`${id}-hint`} className="cc-note">{hint}</p>}
      {/* Always present, so screen readers announce the error when it appears. */}
      <p id={`${id}-error`} className="cc-field__error" aria-live="polite">
        {error && <><Icon name="warning" />{error}</>}
      </p>
    </div>
  );
}

function useControl({ error, hint }: Omit<Common, 'label'>) {
  const id = useId();
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ');
  return { id, className: 'cc-control', 'aria-invalid': Boolean(error), 'aria-describedby': describedBy || undefined };
}

export function TextField({ label, error, hint, ...input }: Common & Omit<ComponentProps<'input'>, 'id' | 'className'>) {
  const control = useControl({ error, hint });
  return (
    <Frame id={control.id} label={label} error={error} hint={hint} required={input.required}>
      <input {...input} {...control} />
    </Frame>
  );
}

export function SelectField({ label, error, hint, ...select }: Common & Omit<ComponentProps<'select'>, 'id' | 'className'>) {
  const control = useControl({ error, hint });
  return (
    <Frame id={control.id} label={label} error={error} hint={hint} required={select.required}>
      <select {...select} {...control} />
    </Frame>
  );
}

export function TextAreaField({ label, error, hint, ...area }: Common & Omit<ComponentProps<'textarea'>, 'id' | 'className'>) {
  const control = useControl({ error, hint });
  return (
    <Frame id={control.id} label={label} error={error} hint={hint} required={area.required}>
      <textarea {...area} {...control} />
    </Frame>
  );
}
