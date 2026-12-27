import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Icon } from '@/components/ui/icon';
import { LoadingList, NoAccess, StatePanel } from '@/components/ui/states';
import { FailingScreen } from './failing-screen';

export const metadata: Metadata = { title: 'Estados compartidos · ContruControl', robots: { index: false } };

const here = '/componentes/estados';
const states = {
  vacio: (
    <StatePanel icon="site" title="Aún no tienes obras" detail="Crea la primera o convierte una cotización aceptada.">
      <Link className="cc-btn cc-btn--primary" href={`${here}/cargando`}><Icon name="add" />Nueva obra</Link>
      <Link className="cc-btn cc-btn--secondary" href={`${here}/cargando`}>Ver cotizaciones</Link>
    </StatePanel>
  ),
  error: (
    <StatePanel icon="warning" tone="error" title="No pudimos cargar tus obras" detail="Lo que guardaste sigue en este teléfono.">
      <Link className="cc-btn cc-btn--primary" href={`${here}/cargando`}><Icon name="sync" />Reintentar</Link>
      <Link className="cc-btn cc-btn--secondary" href={`${here}/vacio`}>Ver pendientes</Link>
    </StatePanel>
  ),
  cargando: <LoadingList label="Cargando obras" />,
  'sin-permiso': <NoAccess />,
  fallo: <FailingScreen />,
};

/** One example of each shared state, with fictional content. */
export default async function StatePage({ params }: { params: Promise<{ estado: string }> }) {
  const { estado } = await params;
  if (!Object.hasOwn(states, estado)) notFound();
  return (
    <>
      <header className="cc-topbar"><h1>Obras</h1></header>
      <main className="cc-page cc-page--compact">{states[estado as keyof typeof states]}</main>
    </>
  );
}
