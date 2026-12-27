import type { Metadata } from 'next';
import { QuoteView } from './quote-view';

export const metadata: Metadata = { title: 'Cotización · ContruControl', robots: { index: false, follow: false }, referrer: 'no-referrer' };

export default async function PublicQuotePage({ params }: { params: Promise<{ token: string }> }) {
  return <main className="cc-quote-page"><QuoteView token={(await params).token} /></main>;
}
