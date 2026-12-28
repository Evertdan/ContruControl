import type { Metadata } from 'next';
import { Collect } from './collect';

export const metadata: Metadata = { title: 'Registrar cobro · ContruControl' };

export default async function CollectPage({ params }: { params: Promise<{ id: string }> }) {
  return <Collect id={(await params).id} />;
}
