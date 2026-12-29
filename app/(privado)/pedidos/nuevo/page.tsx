import type { Metadata } from 'next';
import { NewOrder } from './new-order';

export const metadata: Metadata = { title: 'Pedido de material · ContruControl' };

export default function NewOrderPage() {
  return <NewOrder />;
}
