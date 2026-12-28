import type { Metadata } from 'next';
import { MovementDetail } from './movement-detail';

export const metadata: Metadata = { title: 'Movimiento · ContruControl' };

export default async function MovementPage({ params }: { params: Promise<{ id: string }> }) {
  return <MovementDetail id={(await params).id} />;
}
