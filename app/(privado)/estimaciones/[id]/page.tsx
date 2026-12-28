import type { Metadata } from 'next';
import { EstimateDetail } from './estimate-detail';

export const metadata: Metadata = { title: 'Estimación · ContruControl' };

export default async function EstimatePage({ params }: { params: Promise<{ id: string }> }) {
  return <EstimateDetail id={(await params).id} />;
}
