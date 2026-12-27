import type { Metadata } from 'next';
import { QuoteDetail } from './quote-detail';

export const metadata: Metadata = { title: 'Cotización · ContruControl' };

export default async function QuotePage({ params }: { params: Promise<{ id: string }> }) {
  return <QuoteDetail id={(await params).id} />;
}
