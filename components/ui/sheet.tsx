'use client';
import { type ReactNode, useEffect, useId, useRef } from 'react';
import { Button } from './button';
import { Icon } from './icon';

type Props = { open: boolean; title: string; /** On a desktop, a form that fills the right side instead of the center. */ side?: boolean; onClose: () => void; children: ReactNode };

/** A panel over the screen: at the bottom of a phone, in the center or on the right side of a desktop. */
export function Sheet({ open, title, side = false, onClose, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (open && !dialog?.open) dialog?.showModal();
    if (!open && dialog?.open) dialog.close();
  }, [open]);
  return (
    // Closing it from the parent also sends the close event: the parent already knows.
    // A press outside the content reaches the dialog itself.
    <dialog ref={ref} className={side ? 'cc-sheet cc-sheet--side' : 'cc-sheet'} aria-labelledby={titleId} onClose={() => open && onClose()} onClick={(event) => event.target === ref.current && onClose()}>
      <div className="cc-sheet__content">
        <header>
          <h2 id={titleId}>{title}</h2>
          <Button variant="icon" aria-label="Cerrar" onClick={onClose}><Icon name="close" size={24} /></Button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
