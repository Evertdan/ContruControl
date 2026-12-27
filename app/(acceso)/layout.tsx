import type { ReactNode } from 'react';

/** The screens before entering: only the form in a phone, with the promise at its side in a desktop. */
export default function AccessLayout({ children }: { children: ReactNode }) {
  return (
    <div className="cc-access">
      <aside>
        {/* eslint-disable-next-line @next/next/no-img-element -- a brand SVG needs no optimization */}
        <img src="/brand/logo-horizontal-inverse.svg" alt="" width={268} />
        <div>
          <p className="cc-access__promise">Cotiza en 2 minutos y controla tu obra desde cualquier lugar</p>
          <p>Funciona con o sin señal, en tu teléfono y en tu computadora.</p>
        </div>
      </aside>
      {children}
    </div>
  );
}
