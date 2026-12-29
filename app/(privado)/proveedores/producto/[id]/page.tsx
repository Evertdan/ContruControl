import type { Metadata } from 'next';
import { ProductDetail } from './product-detail';

export const metadata: Metadata = { title: 'Producto · ContruControl' };

export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  return <ProductDetail id={(await params).id} />;
}
