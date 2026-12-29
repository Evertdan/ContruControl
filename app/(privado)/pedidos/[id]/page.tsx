import type { Metadata } from 'next';
import { OrderDetail } from './order-detail';

export const metadata: Metadata = { title: 'Pedido · ContruControl' };

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  return <OrderDetail id={(await params).id} />;
}
