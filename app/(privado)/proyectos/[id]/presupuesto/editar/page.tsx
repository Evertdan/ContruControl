import type { Metadata } from 'next';
import { EditBudget } from './edit-budget';

export const metadata: Metadata = { title: 'Editar presupuesto · ContruControl' };

export default async function EditBudgetPage({ params }: { params: Promise<{ id: string }> }) {
  return <EditBudget id={(await params).id} />;
}
