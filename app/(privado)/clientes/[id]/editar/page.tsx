import type { Metadata } from 'next';
import { EditClient } from './edit-client';

export const metadata: Metadata = { title: 'Editar cliente · ContruControl' };

export default async function EditClientPage({ params }: { params: Promise<{ id: string }> }) {
  return <EditClient id={(await params).id} />;
}
