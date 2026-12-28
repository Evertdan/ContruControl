'use client';
import { type DragEvent, useId } from 'react';

type Props = { label: string; hint: string; accept: string; file?: File; error?: string; disabled?: boolean; onPick: (file: File) => void };

/** Chooses one file, or takes the one that is dropped on it. */
export function FilePicker({ label, hint, accept, file, error, disabled, onPick }: Props) {
  const id = useId();
  function drop(event: DragEvent) {
    event.preventDefault();
    const one = event.dataTransfer.files[0];
    if (one && !disabled) onPick(one);
  }
  return (
    <div className="cc-drop" onDragOver={(event) => event.preventDefault()} onDrop={drop}>
      {/* Emptied after each choice, so the same file can be tried again. */}
      <input id={id} type="file" accept={accept} disabled={disabled} aria-describedby={`${id}-hint ${id}-error`} onChange={({ target }) => { const one = target.files?.[0]; target.value = ''; if (one) onPick(one); }} />
      <label htmlFor={id} className="cc-btn cc-btn--secondary">{file ? 'Elegir otro archivo' : label}</label>
      {file && <strong role="status">{file.name}</strong>}
      <p id={`${id}-hint`} className="cc-note">{hint}</p>
      <p id={`${id}-error`} className="cc-field__error" aria-live="polite">{error}</p>
    </div>
  );
}
