import type { Metadata } from 'next';
import { Warehouses } from './warehouses';

export const metadata: Metadata = { title: 'Bodegas · ContruControl' };

export default function WarehousesPage() {
  return <Warehouses />;
}
