import type { Metadata } from 'next';
import { EditTool } from './edit-tool';

export const metadata: Metadata = { title: 'Editar herramienta · ContruControl' };

export default async function EditToolPage({ params }: { params: Promise<{ id: string }> }) {
  return <EditTool id={(await params).id} />;
}
