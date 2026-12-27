'use client';
import type { ComponentProps } from 'react';
import { Icon } from './icon';

type Props = Omit<ComponentProps<'button'>, 'aria-busy' | 'aria-disabled'> & {
  variant?: 'primary' | 'secondary' | 'tertiary' | 'danger' | 'icon';
  /** Keeps the focus and ignores new presses while the operation runs. */
  busy?: boolean;
};

export function Button({ variant = 'primary', busy = false, type = 'button', className = '', onClick, children, ...rest }: Props) {
  return (
    <button
      {...rest}
      type={type}
      className={`cc-btn cc-btn--${variant} ${className}`.trim()}
      aria-busy={busy || undefined}
      aria-disabled={busy || undefined}
      onClick={(event) => (busy ? event.preventDefault() : onClick?.(event))}
    >
      {busy && <Icon name="sync" />}
      {children}
    </button>
  );
}
