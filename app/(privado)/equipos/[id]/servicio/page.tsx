import type { Metadata } from 'next';
import { Service } from './service';

export const metadata: Metadata = { title: 'Registrar servicio · ContruControl' };

export default async function ServicePage({ params }: { params: Promise<{ id: string }> }) {
  return <Service id={(await params).id} />;
}
