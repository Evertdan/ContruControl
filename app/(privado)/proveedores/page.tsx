import type { Metadata } from 'next';
import { Suppliers } from './suppliers';

export const metadata: Metadata = { title: 'Proveedores · ContruControl' };

export default function SuppliersPage() {
  return <Suppliers />;
}
