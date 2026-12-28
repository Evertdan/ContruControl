import type { Metadata } from 'next';
import { Simulations } from './simulations';

export const metadata: Metadata = { title: 'Simulador · ContruControl' };

export default function SimulatorPage() {
  return <Simulations />;
}
