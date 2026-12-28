import type { Metadata } from 'next';
import { Movements } from './movements';

export const metadata: Metadata = { title: 'Movimientos de inventario · ContruControl' };

export default function MovementsPage() {
  return <Movements />;
}
