import type { Metadata } from 'next';
import { Crew } from './crew';

export const metadata: Metadata = { title: 'Personal de la obra · ContruControl' };

export default async function CrewPage({ params }: { params: Promise<{ id: string }> }) {
  return <Crew id={(await params).id} />;
}
