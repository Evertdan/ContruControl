import type { Metadata } from 'next';
import { EditEquipment } from './edit-equipment';

export const metadata: Metadata = { title: 'Editar equipo · ContruControl' };

export default async function EditEquipmentPage({ params }: { params: Promise<{ id: string }> }) {
  return <EditEquipment id={(await params).id} />;
}
