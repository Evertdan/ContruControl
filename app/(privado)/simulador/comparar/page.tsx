import type { Metadata } from 'next';
import { Compare } from './compare';

export const metadata: Metadata = { title: 'Comparar simulaciones · ContruControl' };

export default function ComparePage() {
  return <Compare />;
}
