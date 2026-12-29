import type { Metadata } from 'next';
import { ProjectOrders } from './project-orders';

export const metadata: Metadata = { title: 'Pedidos de la obra · ContruControl' };

export default async function ProjectOrdersPage({ params }: { params: Promise<{ id: string }> }) {
  return <ProjectOrders id={(await params).id} />;
}
