import type { Metadata } from 'next';
import { EditQuote } from '../../nueva/quoter';

export const metadata: Metadata = { title: 'Editar cotización · ContruControl' };

export default async function EditQuotePage({ params }: { params: Promise<{ id: string }> }) {
  return <EditQuote id={(await params).id} />;
}
