'use client';
import { type PointerEvent, useRef } from 'react';

const [width, height] = [800, 400];

/** Where a person signs with a finger, a pen or the mouse. `onDraw` gives the drawing after each stroke. */
export function SignaturePad({ label, hint, disabled, onDraw }: { label: string; hint: string; disabled?: boolean; onDraw: (image: File) => void }) {
  const last = useRef<{ pointer: number; x: number; y: number }>(undefined);
  const at = ({ currentTarget, clientX, clientY }: PointerEvent<HTMLCanvasElement>) => {
    const box = currentTarget.getBoundingClientRect();
    return { x: ((clientX - box.left) * width) / box.width, y: ((clientY - box.top) * height) / box.height };
  };
  function line(event: PointerEvent<HTMLCanvasElement>, from: { x: number; y: number }) {
    const to = at(event);
    const ink = event.currentTarget.getContext('2d')!;
    Object.assign(ink, { lineWidth: 5, lineCap: 'round', strokeStyle: '#111' });
    ink.beginPath();
    ink.moveTo(from.x, from.y);
    ink.lineTo(to.x, to.y);
    ink.stroke();
    last.current = { pointer: event.pointerId, ...to };
  }
  function end(event: PointerEvent<HTMLCanvasElement>) {
    if (last.current?.pointer !== event.pointerId) return;
    last.current = undefined;
    // At once: a drawing that arrives later could be missing its last stroke, or come back after cleaning it.
    const image = atob(event.currentTarget.toDataURL('image/png').split(',')[1]!);
    onDraw(new File([Uint8Array.from(image, (one) => one.charCodeAt(0))], 'firma.png', { type: 'image/png' }));
  }
  return (
    <div className="cc-signature">
      <canvas
        width={width}
        height={height}
        role="img"
        aria-label={label}
        onPointerDown={(event) => {
          // A second finger, or the palm, does not draw.
          if (disabled || last.current || event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          line(event, at(event));
        }}
        onPointerMove={(event) => { if (last.current?.pointer === event.pointerId) line(event, last.current); }}
        onPointerUp={end}
        onPointerCancel={end}
      />
      <p className="cc-note">{hint}</p>
    </div>
  );
}
