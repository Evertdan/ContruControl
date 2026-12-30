import type { Metadata } from 'next';
import { NewEquipment } from './new-equipment';

export const metadata: Metadata = { title: 'Nuevo equipo · ContruControl' };

export default function NewEquipmentPage() {
  return <NewEquipment />;
}
