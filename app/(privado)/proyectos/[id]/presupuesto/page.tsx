import type { Metadata } from 'next';
import { Budget } from './budget';

export const metadata: Metadata = { title: 'Presupuesto de obra · ContruControl' };

export default async function BudgetPage({ params }: { params: Promise<{ id: string }> }) {
  return <Budget id={(await params).id} />;
}
