import type { ReactNode } from 'react';
import type { Tone } from './badge';
import { Icon, type IconName } from './icon';

const icons: Record<Tone, IconName> = { success: 'check', warning: 'warning', error: 'warning', info: 'file', neutral: 'clock' };

/** Errors interrupt the screen reader; the rest waits its turn. */
export function Alert({ tone, children, action }: { tone: Tone; children: ReactNode; action?: ReactNode }) {
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`cc-alert cc-tone--${tone}`}>
      <Icon name={icons[tone]} />
      <p>{children}</p>
      {action}
    </div>
  );
}
