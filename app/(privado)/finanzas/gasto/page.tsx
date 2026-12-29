import type { Metadata } from 'next';
import { NewExpense } from './new-expense';

export const metadata: Metadata = { title: 'Registrar gasto · ContruControl' };

export default function NewExpensePage() {
  return <NewExpense />;
}
