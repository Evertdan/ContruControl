import type { Metadata } from 'next';
import { NewWorker } from './new-worker';

export const metadata: Metadata = { title: 'Nuevo trabajador · ContruControl' };

export default function NewWorkerPage() {
  return <NewWorker />;
}
