import type { Metadata } from 'next';
import { Repair } from './repair';

export const metadata: Metadata = { title: 'Marcar reparada · ContruControl' };

export default async function RepairPage({ params }: { params: Promise<{ id: string; event: string }> }) {
  const { id, event } = await params;
  return <Repair id={id} failureId={event} />;
}
