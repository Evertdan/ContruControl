import type { Metadata } from 'next';
import { Fleet } from './fleet';

export const metadata: Metadata = { title: 'Equipos · ContruControl' };

export default function EquipmentPage() {
  return <Fleet />;
}
