import type { Metadata } from 'next';
import { Payables } from './payables';

export const metadata: Metadata = { title: 'Por pagar · ContruControl' };

export default function PayablesPage() {
  return <Payables />;
}
