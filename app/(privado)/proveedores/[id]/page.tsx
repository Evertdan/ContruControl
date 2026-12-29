import type { Metadata } from 'next';
import { SupplierDetail } from './supplier-detail';

export const metadata: Metadata = { title: 'Proveedor · ContruControl' };

export default async function SupplierPage({ params }: { params: Promise<{ id: string }> }) {
  return <SupplierDetail id={(await params).id} />;
}
