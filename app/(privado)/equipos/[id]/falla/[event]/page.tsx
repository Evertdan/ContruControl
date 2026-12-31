import type { Metadata } from 'next';
import { FailureDetail } from './repair';

export const metadata: Metadata = { title: 'Detalle de falla · ContruControl' };

export default async function FailurePage({ params }: { params: Promise<{ id: string; event: string }> }) {
  const { id, event } = await params;
  return <FailureDetail id={id} failureId={event} />;
}
