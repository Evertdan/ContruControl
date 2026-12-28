import type { Metadata } from 'next';
import { EditMaterial } from './edit-material';

export const metadata: Metadata = { title: 'Editar material · ContruControl' };

export default async function EditMaterialPage({ params }: { params: Promise<{ id: string }> }) {
  return <EditMaterial id={(await params).id} />;
}
