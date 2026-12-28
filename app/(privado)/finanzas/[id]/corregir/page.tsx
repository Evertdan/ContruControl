import type { Metadata } from 'next';
import { CorrectExpense } from './correct-expense';

export const metadata: Metadata = { title: 'Corregir gasto · ContruControl' };

export default async function CorrectExpensePage({ params }: { params: Promise<{ id: string }> }) {
  return <CorrectExpense id={(await params).id} />;
}
