import type { ReactNode } from 'react';
import { Icon, type IconName } from './icon';

export type Tone = 'success' | 'warning' | 'error' | 'info' | 'neutral';

/** The text always names the state: color is never the only signal. */
export function Badge({ tone, icon, children }: { tone: Tone; icon: IconName; children: ReactNode }) {
  return (
    <span className={`cc-badge cc-tone--${tone}`}>
      <Icon name={icon} size={14} />
      {children}
    </span>
  );
}
