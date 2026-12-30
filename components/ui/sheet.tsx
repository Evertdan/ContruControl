'use client';
import { type ReactNode, useId, useLayoutEffect, useRef } from 'react';
import { Button } from './button';
import { Icon } from './icon';

type Props = { open: boolean; title: string; /** On a desktop, a form that fills the right side instead of the center. */ side?: boolean; /** The whole screen, to look at something: a way back and what can be done with it. */ view?: { subtitle: string; actions?: ReactNode }; onClose: () => void; children: ReactNode };

/** A panel over the screen: at the bottom of a phone, in the center or on the right side of a desktop. */
export function Sheet({ open, title, side = false, view, onClose, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // Closing before it leaves the page gives the focus back to what opened it.
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (open && !dialog?.open) dialog?.showModal();
    return () => dialog?.close();
  }, [open]);
  return (
    // Closing it from the parent also sends the close event: the parent already knows.
    // A dialog that was opened again before its close event arrived stays.
    // A press outside the content reaches the dialog itself.
    <dialog ref={ref} className={view ? 'cc-sheet cc-view' : side ? 'cc-sheet cc-sheet--side' : 'cc-sheet'} aria-labelledby={titleId} onClose={() => open && !ref.current?.open && onClose()} onClick={(event) => event.target === ref.current && onClose()}>
      {view ? (
        <div className="cc-view__content">
          <Button variant="secondary" className="cc-view__back" aria-label="Volver" onClick={onClose}><Icon name="back" size={24} /><span className="cc-only-desktop">Volver</span></Button>
          <div className="cc-view__title">
            <h2 id={titleId}>{title}</h2>
            <p className="cc-note">{view.subtitle}</p>
          </div>
          <div className="cc-view__body">{children}</div>
          <div className="cc-view__actions">{view.actions}</div>
        </div>
      ) : (
        <div className="cc-sheet__content">
          <header>
            <h2 id={titleId}>{title}</h2>
            <Button variant="icon" aria-label="Cerrar" onClick={onClose}><Icon name="close" size={24} /></Button>
          </header>
          {children}
        </div>
      )}
    </dialog>
  );
}
