import type { Metadata } from 'next';
import { HirePage } from './hire-page';

export const metadata: Metadata = { title: 'Contratar plan · ContruControl' };

export default function HirePlanPage() {
  return <HirePage />;
}
