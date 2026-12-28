import type { Metadata } from 'next';
import { OwnExpenses } from './own-expenses';

export const metadata: Metadata = { title: 'Mis gastos · ContruControl' };

export default function FinancePage() {
  return <OwnExpenses />;
}
