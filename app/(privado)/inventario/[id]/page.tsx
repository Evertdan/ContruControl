import type { Metadata } from 'next';
import { MaterialDetail } from './material-detail';

export const metadata: Metadata = { title: 'Material · ContruControl' };

export default async function MaterialPage({ params }: { params: Promise<{ id: string }> }) {
  return <MaterialDetail id={(await params).id} />;
}
