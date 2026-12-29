import type { Metadata } from 'next';
import { Periods } from './periods';

export const metadata: Metadata = { title: 'Prenómina · ContruControl' };

export default function PayrollPage() {
  return <Periods />;
}
