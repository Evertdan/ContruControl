import type { Metadata } from 'next';
import { NewSimulation } from './new-simulation';

export const metadata: Metadata = { title: 'Nueva simulación · ContruControl' };

export default function NewSimulationPage() {
  return <NewSimulation />;
}
