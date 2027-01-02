import type { Metadata } from 'next';
import { Plan } from './plan';

export const metadata: Metadata = { title: 'Plan y pago · ContruControl' };

/** The provider sends back to `?pago=listo` whoever finished its page, and to `?pago=sin-terminar` who left it: docs/05. */
export default async function PlanPage({ searchParams }: { searchParams: Promise<{ pago?: string | string[] }> }) {
  const { pago } = await searchParams;
  return <Plan isBack={pago === 'listo'} hasLeft={pago === 'sin-terminar'} />;
}
