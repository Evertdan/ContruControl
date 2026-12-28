import type { Metadata } from 'next';
import { EditTemplate } from '../../template-form';

export const metadata: Metadata = { title: 'Editar plantilla · ContruControl' };

export default async function EditTemplatePage({ params }: { params: Promise<{ id: string }> }) {
  return <EditTemplate id={(await params).id} />;
}
