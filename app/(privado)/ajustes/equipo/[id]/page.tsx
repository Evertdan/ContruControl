import type { Metadata } from 'next';
import { Person } from './person';

export const metadata: Metadata = { title: 'Persona del equipo · ContruControl' };

export default async function PersonPage({ params }: { params: Promise<{ id: string }> }) {
  return <Person id={(await params).id} />;
}
