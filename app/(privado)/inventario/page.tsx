import type { Metadata } from 'next';
import { Inventory } from './inventory';

export const metadata: Metadata = { title: 'Inventario · ContruControl' };

export default function InventoryPage() {
  return <Inventory />;
}
