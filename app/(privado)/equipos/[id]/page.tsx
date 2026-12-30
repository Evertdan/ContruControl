import type { Metadata } from 'next';
import { EquipmentDetail } from './equipment-detail';

export const metadata: Metadata = { title: 'Equipo · ContruControl' };

export default async function OneEquipmentPage({ params }: { params: Promise<{ id: string }> }) {
  return <EquipmentDetail id={(await params).id} />;
}
