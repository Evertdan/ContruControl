'use client';
import Link from 'next/link';
import { type ReactNode, useState, useSyncExternalStore } from 'react';
import { Button } from './ui/button';

const place = 'cc_welcome';
const steps = [
  { image: 'equipo-casco', title: 'Tu obra, en el bolsillo', detail: 'Gastos, asistencia y bitácora desde donde estás.' },
  { image: 'casa', title: 'Cotiza en 2 minutos', detail: 'Elige una plantilla, ajusta tu utilidad y comparte.' },
  { image: 'bomba', title: 'Funciona sin señal', detail: 'Captura en obra. Se sube solo cuando vuelve la conexión.' },
] as const;

/** A browser that keeps nothing does not show it: it would come back every time. */
function isNew(): boolean {
  try {
    if (localStorage.getItem(place)) return false;
    localStorage.setItem(`${place}_try`, '1');
    localStorage.removeItem(`${place}_try`);
    return true;
  } catch { return false; }
}
const forget = () => { try { localStorage.setItem(place, '1'); } catch { /* it was not shown */ } };
const never = () => () => {};

/** What the app is for, only the first time that it opens on this device. After it, the start screen. */
export function Welcome({ children }: { children: ReactNode }) {
  const isFirst = useSyncExternalStore(never, isNew, () => false);
  const [step, setStep] = useState(0);
  const [isDone, setIsDone] = useState(false);
  const shown = steps[step]!;
  if (!isFirst || isDone) return children;
  const finish = () => { forget(); setIsDone(true); };
  return (
    <main className="cc-welcome">
      {/* eslint-disable-next-line @next/next/no-img-element -- a drawing needs no optimization */}
      <img src={`/ilustraciones/${shown.image}.svg`} alt="" />
      <div aria-live="polite">
        <h1>{shown.title}</h1>
        <p>{shown.detail}</p>
      </div>
      <p className="cc-welcome__steps"><span className="cc-hidden">Paso {step + 1} de {steps.length}</span>{steps.map(({ image }, position) => <span key={image} aria-hidden="true" data-current={position === step} />)}</p>
      <div className="cc-row">
        {step < steps.length - 1 ? (
          <><Button variant="secondary" onClick={finish}>Saltar</Button><Button onClick={() => setStep(step + 1)}>Siguiente</Button></>
        ) : (
          <><Link className="cc-btn cc-btn--secondary" href="/entrar" onClick={forget}>Ya tengo cuenta</Link><Link className="cc-btn cc-btn--primary" href="/crear-cuenta" onClick={forget}>Crear cuenta</Link></>
        )}
      </div>
    </main>
  );
}
