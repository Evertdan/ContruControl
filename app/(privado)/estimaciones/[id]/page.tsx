import type { Metadata } from 'next';
import { EstimateDetail } from './estimate-detail';

export const metadata: Metadata = { title: 'Estimación · ContruControl' };

export default async function EstimatePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ cancelar?: string | string[] }> }) {
  return <EstimateDetail id={(await params).id} isCancelling={(await searchParams).cancelar === '1'} />;
}
