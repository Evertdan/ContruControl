import type { Metadata } from 'next';
import { WorkerDetail } from './worker-detail';

export const metadata: Metadata = { title: 'Trabajador · ContruControl' };

export default async function WorkerPage({ params }: { params: Promise<{ id: string }> }) {
  return <WorkerDetail id={(await params).id} />;
}
