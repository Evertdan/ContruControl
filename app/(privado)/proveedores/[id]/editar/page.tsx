import type { Metadata } from 'next';
import { EditSupplier } from './edit-supplier';

export const metadata: Metadata = { title: 'Editar proveedor · ContruControl' };

export default async function EditSupplierPage({ params }: { params: Promise<{ id: string }> }) {
  return <EditSupplier id={(await params).id} />;
}
