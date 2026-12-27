import Link from 'next/link';
import type { ReactNode } from 'react';
import { Icon, type IconName } from './icon';

export function Loading({ label = 'Cargando' }: { label?: string }) {
  return (
    <div role="status" className="cc-skeleton">
      <p className="cc-note">{label}</p>
      <div className="cc-skeleton" aria-hidden="true"><span /><span /><span /></div>
    </div>
  );
}

/** Inside a card: what happened and what to do next. A whole screen uses StatePanel. */
export function Message({ title, detail, action, error = false }: { title: string; detail?: string; action?: ReactNode; error?: boolean }) {
  return (
    <div className="cc-state" role={error ? 'alert' : undefined}>
      <h3>{title}</h3>
      {detail && <p>{detail}</p>}
      {action}
    </div>
  );
}

/** What fills a screen without content. The first action is the main one. */
export function StatePanel({ icon, tone = 'primary', title, detail, children }: { icon: IconName; tone?: 'primary' | 'error' | 'denied'; title: string; detail: ReactNode; children?: ReactNode }) {
  return (
    <section className="cc-panel" role={tone === 'error' ? 'alert' : undefined}>
      <span className={`cc-panel__icon cc-panel__icon--${tone}`}><Icon name={icon} size={38} /></span>
      <h2>{title}</h2>
      <p>{detail}</p>
      <div className="cc-panel__actions">{children}</div>
    </section>
  );
}

export function NoAccess() {
  return (
    <StatePanel icon="shield" tone="denied" title="No tienes acceso a esta sección" detail="Pídele a un Admin de tu empresa que cambie tus permisos.">
      <Link href="/" className="cc-btn cc-btn--primary">Volver al inicio</Link>
    </StatePanel>
  );
}

/** The shape of a list while it arrives: cards on a phone, rows on a desktop. */
export function LoadingList({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="cc-loading">
      {Array.from({ length: 6 }, (_, row) => <div key={row} className="cc-loading__row"><span /><span /><span /><span /></div>)}
    </div>
  );
}
