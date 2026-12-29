import type { Metadata } from 'next';
import { ClientBalances } from './client-balances';

export const metadata: Metadata = { title: 'Reporte por cliente · ContruControl' };

export default function ClientBalancesPage() {
  return <ClientBalances />;
}
