import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';

export const metadata: Metadata = { title: 'Componentes base · ContruControl', robots: { index: false } };

const colors = [
  ['--cc-brand-orange', 'Naranja industrial', '#F58220', 'Acción principal y selección'],
  ['--cc-brand-graphite', 'Grafito', '#222A32', 'Texto y navegación'],
  ['--cc-brand-steel', 'Gris acero', '#64748B', 'Bordes de control e iconos'],
  ['--cc-brand-concrete', 'Blanco concreto', '#F5F5F5', 'Fondo general'],
  ['--cc-link', 'Naranja oscuro', '#9A4100', 'Enlaces y foco'],
] as const;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="cc-section"><h2>{title}</h2>{children}</section>;
}

/* eslint-disable @next/next/no-img-element -- the brand files are SVG and need no optimization */
export default function ComponentsPage() {
  return (
    <main className="cc-page">
      <h1>Componentes base</h1>
      <Section title="Logotipo">
        <div className="cc-grid">
          <div className="cc-card cc-center"><img src="/brand/logo-horizontal.svg" alt="Logotipo a color" width={273} height={70} /></div>
          <div className="cc-card cc-inverse cc-center"><img src="/brand/logo-horizontal-inverse.svg" alt="Logotipo para fondo oscuro" width={273} height={70} /></div>
          <div className="cc-card cc-center">
            {[80, 40, 24].map((size) => <img key={size} src="/brand/isotype.svg" alt={`Isotipo de ${size} px`} height={size} width={Math.round((size * 480) / 564)} />)}
          </div>
        </div>
      </Section>
      <Section title="Color">
        <div className="cc-grid cc-grid--small">
          {colors.map(([token, name, hex, use]) => (
            <div key={token} className="cc-card">
              <div className="cc-swatch" style={{ background: `var(${token})` }} />
              <h3>{name}</h3>
              <p className="cc-note">{hex}<br />{use}</p>
            </div>
          ))}
        </div>
      </Section>
      <Section title="Botones">
        <div className="cc-card cc-row">
          <Button>Guardar gasto</Button>
          <Button busy>Guardando</Button>
          <Button disabled>No disponible</Button>
          <Button variant="secondary">Cancelar</Button>
          <Button variant="tertiary">Ver detalle</Button>
          <Button variant="danger">Cancelar pedido</Button>
        </div>
      </Section>
    </main>
  );
}
