import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SelectField, TextField } from '@/components/ui/field';
import { Loading, Message } from '@/components/ui/states';
import { ConfirmDemo, FieldErrorDemo, TableDemo } from './demos';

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
      <Section title="Campos">
        <div className="cc-card cc-grid">
          <TextField label="Nombre de la obra" required defaultValue="Casa García" />
          <FieldErrorDemo />
          <SelectField label="Forma de pago" defaultValue="avance"><option value="avance">Por avance</option><option value="fecha">Por fecha</option></SelectField>
        </div>
      </Section>
      <Section title="Estados">
        <div className="cc-card cc-row">
          <Badge tone="success" icon="check">Aprobada</Badge>
          <Badge tone="warning" icon="clock">Por aprobar</Badge>
          <Badge tone="error" icon="close">Rechazada</Badge>
          <Badge tone="info" icon="upload">Enviada</Badge>
          <Badge tone="neutral" icon="file">Borrador</Badge>
          <Badge tone="neutral" icon="sync">Pendiente de sincronizar</Badge>
          <Badge tone="success" icon="cloud">Sincronizado</Badge>
          <Badge tone="error" icon="warning">Conflicto</Badge>
        </div>
      </Section>
      <Section title="Pantallas sin datos">
        <div className="cc-grid">
          <div className="cc-card"><Loading /></div>
          <div className="cc-card"><Message title="Aún no tienes cotizaciones" action={<Button>Crear la primera</Button>} /></div>
          <div className="cc-card"><Message error title="No pudimos cargar tus obras" detail="Revisa tu conexión e intenta de nuevo." action={<Button variant="secondary">Reintentar</Button>} /></div>
        </div>
      </Section>
      <Section title="Tablas"><div className="cc-card"><TableDemo /></div></Section>
      <Section title="Avisos y confirmaciones">
        <Alert tone="info">Guardado en este dispositivo. Se sincronizará cuando sea posible.</Alert>
        <Alert tone="warning">Sin conexión. Tus capturas se guardan aquí.</Alert>
        <ConfirmDemo />
      </Section>
    </main>
  );
}
