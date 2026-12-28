import type { Metadata } from 'next';
import { ReceiptViewer } from './receipt-viewer';

export const metadata: Metadata = { title: 'Comprobante · ContruControl' };

export default async function ReceiptPage({ params }: { params: Promise<{ id: string; file: string }> }) {
  const { id, file } = await params;
  return <ReceiptViewer movementId={id} fileId={file} />;
}
