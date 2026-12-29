import type { Metadata } from 'next';
import { SendQuote } from './send-quote';

export const metadata: Metadata = { title: 'Enviar cotización · ContruControl' };

export default async function SendQuotePage({ params }: { params: Promise<{ id: string }> }) {
  return <SendQuote id={(await params).id} />;
}
