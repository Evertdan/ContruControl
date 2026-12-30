import type { Metadata } from 'next';
import { ProjectExpenses } from './project-expenses';

export const metadata: Metadata = { title: 'Gastos de la obra · ContruControl' };

export default async function ProjectExpensesPage({ params }: { params: Promise<{ id: string }> }) {
  return <ProjectExpenses id={(await params).id} />;
}
