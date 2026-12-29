'use client';
import { type ReactNode, useEffect, useId, useRef } from 'react';
import { Button } from './button';

type Props = { open: boolean; title: string; children: ReactNode; confirm: string; cancel?: string; busy?: boolean; danger?: boolean; onConfirm: () => void; onClose: () => void };

/** Short decisions only. The browser keeps the focus inside and returns it on close. */
export function ConfirmDialog({ open, title, children, confirm, cancel = 'Regresar', busy = false, danger = true, onConfirm, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (open && !dialog?.open) dialog?.showModal();
    if (!open && dialog?.open) dialog.close();
  }, [open]);
  return (
    <dialog ref={ref} className="cc-dialog" aria-labelledby={titleId} onClose={onClose} onCancel={(event) => busy && event.preventDefault()}>
      <h2 id={titleId}>{title}</h2>
      {children}
      <div className="cc-row">
        <Button variant="secondary" disabled={busy} onClick={onClose}>{cancel}</Button>
        <Button variant={danger ? 'danger' : 'primary'} busy={busy} onClick={onConfirm}>{confirm}</Button>
      </div>
    </dialog>
  );
}
