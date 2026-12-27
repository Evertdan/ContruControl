import type { ReactNode } from 'react';

export function Loading({ label = 'Cargando' }: { label?: string }) {
  return (
    <div role="status" className="cc-skeleton">
      <p className="cc-note">{label}</p>
      <div className="cc-skeleton" aria-hidden="true"><span /><span /><span /></div>
    </div>
  );
}

/** Empty and error screens: what happened and what to do next. */
export function Message({ title, detail, action, error = false }: { title: string; detail?: string; action?: ReactNode; error?: boolean }) {
  return (
    <div className="cc-state" role={error ? 'alert' : undefined}>
      <h3>{title}</h3>
      {detail && <p>{detail}</p>}
      {action}
    </div>
  );
}
