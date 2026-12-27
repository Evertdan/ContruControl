import type { Metadata } from 'next';
import { ClientPreview } from './preview';

export const metadata: Metadata = { title: 'Como la recibe el cliente · ContruControl' };

export default async function ClientPreviewPage({ params }: { params: Promise<{ id: string }> }) {
  return <ClientPreview id={(await params).id} />;
}
