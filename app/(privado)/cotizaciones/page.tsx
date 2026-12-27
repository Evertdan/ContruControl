import type { Metadata } from 'next';
import { Quotes } from './quotes';

export const metadata: Metadata = { title: 'Cotizaciones · ContruControl' };

export default function QuotesPage() {
  return <Quotes />;
}
