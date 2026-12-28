import type { Metadata } from 'next';
import { PayableDetail } from './payable-detail';

export const metadata: Metadata = { title: 'Cuenta por pagar · ContruControl' };

export default async function PayablePage({ params }: { params: Promise<{ id: string }> }) {
  return <PayableDetail id={(await params).id} />;
}
