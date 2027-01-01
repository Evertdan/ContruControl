'use client';
import Link from 'next/link';
import { type ReactNode, useEffect, useState } from 'react';
import { countWaiting } from '@/lib/offline/pending';
import { useOffline } from '../offline/sync';
import { Button } from './button';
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
      <p className="cc-state__title">{title}</p>
      {detail && <p>{detail}</p>}
      {action}
    </div>
  );
}

/** What fills a screen without content. The first action is the main one. */
export function StatePanel({ icon, tone = 'primary', title, detail, children }: { icon: IconName; tone?: 'primary' | 'success' | 'error' | 'denied'; title: string; detail: ReactNode; children?: ReactNode }) {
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
      <Link href="/inicio" className="cc-btn cc-btn--primary">Volver al inicio</Link>
    </StatePanel>
  );
}

/** What did not load, by the answer of the server: `status` is 0 without a signal. */
export function LoadProblem({ status, title, onRetry }: { status: number; title: string; onRetry: () => void }) {
  if (status === 403) return <NoAccess />;
  return <Message error title={title} detail={status === 0 ? 'Conéctate a internet e intenta de nuevo.' : status === 429 ? 'Hiciste muchas consultas seguidas. Espera unos minutos e intenta de nuevo.' : 'Algo falló de nuestro lado. Inténtalo de nuevo.'} action={<><Button onClick={onRetry}>Reintentar</Button><Kept /></>} />;
}

/** What was captured and has not gone up yet: a screen that does not load does not lose it. */
function Kept() {
  const { store, state } = useOffline();
  const [count, setCount] = useState(0);
  useEffect(() => {
    let isCurrent = true;
    if (store) countWaiting(store).then((found) => { if (isCurrent) setCount(found); }, () => {});
    return () => { isCurrent = false; };
  }, [store, state]);
  if (count === 0) return null;
  return (
    <>
      <p>Lo que guardaste sigue en este dispositivo.</p>
      <Link href="/pendientes" className="cc-btn cc-btn--secondary">Ver pendientes</Link>
    </>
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
