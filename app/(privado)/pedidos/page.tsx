import type { Metadata } from 'next';
import { Orders } from './orders';

export const metadata: Metadata = { title: 'Pedidos · ContruControl' };

export default function OrdersPage() {
  return <Orders />;
}
