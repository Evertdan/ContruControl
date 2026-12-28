import type { Metadata } from 'next';
import { EditWorker } from './edit-worker';

export const metadata: Metadata = { title: 'Editar trabajador · ContruControl' };

export default async function EditWorkerPage({ params }: { params: Promise<{ id: string }> }) {
  return <EditWorker id={(await params).id} />;
}
