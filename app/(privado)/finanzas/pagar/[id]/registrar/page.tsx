import type { Metadata } from 'next';
import { Pay } from './pay';

export const metadata: Metadata = { title: 'Registrar pago · ContruControl' };

export default async function PayPage({ params }: { params: Promise<{ id: string }> }) {
  return <Pay id={(await params).id} />;
}
