import type { Metadata } from 'next';
import { NewSupplier } from './new-supplier';

export const metadata: Metadata = { title: 'Nuevo proveedor · ContruControl' };

export default function NewSupplierPage() {
  return <NewSupplier />;
}
