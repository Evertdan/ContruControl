import type { Metadata } from 'next';
import { EditProject } from './edit-project';

export const metadata: Metadata = { title: 'Editar obra · ContruControl' };

export default async function EditProjectPage({ params }: { params: Promise<{ id: string }> }) {
  return <EditProject id={(await params).id} />;
}
