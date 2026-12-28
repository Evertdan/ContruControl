import type { Metadata } from 'next';
import { OneSimulation } from './one-simulation';

export const metadata: Metadata = { title: 'Simulación · ContruControl' };

export default async function SimulationPage({ params }: { params: Promise<{ id: string }> }) {
  return <OneSimulation id={(await params).id} />;
}
