import type { Metadata } from 'next';
import { ReceiptDetail } from './receipt-detail';

export const metadata: Metadata = { title: 'Recibo de nómina · ContruControl' };

export default async function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  return <ReceiptDetail id={(await params).id} />;
}
