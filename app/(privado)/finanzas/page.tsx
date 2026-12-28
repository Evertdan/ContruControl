import type { Metadata } from 'next';
import { Finance } from './finance';

export const metadata: Metadata = { title: 'Finanzas · ContruControl' };

export default function FinancePage() {
  return <Finance />;
}
