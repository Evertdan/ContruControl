import type { Metadata } from 'next';
import { EditEstimate } from '../../estimate-form';

export const metadata: Metadata = { title: 'Editar estimación · ContruControl' };

export default async function EditEstimatePage({ params }: { params: Promise<{ id: string }> }) {
  return <EditEstimate id={(await params).id} />;
}
