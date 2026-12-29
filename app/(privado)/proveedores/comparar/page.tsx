import type { Metadata } from 'next';
import { ComparePrices } from './compare-prices';

export const metadata: Metadata = { title: 'Comparar precios · ContruControl' };

export default function ComparePage() {
  return <ComparePrices />;
}
