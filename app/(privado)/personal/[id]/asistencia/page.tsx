import type { Metadata } from 'next';
import { WorkerDays } from './worker-days';

export const metadata: Metadata = { title: 'Asistencia del trabajador · ContruControl' };

export default async function WorkerDaysPage({ params }: { params: Promise<{ id: string }> }) {
  return <WorkerDays id={(await params).id} />;
}
