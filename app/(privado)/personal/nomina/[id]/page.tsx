import type { Metadata } from 'next';
import { PayrollDetail } from './payroll-detail';

export const metadata: Metadata = { title: 'Prenómina · ContruControl' };

export default async function PayrollDetailPage({ params }: { params: Promise<{ id: string }> }) {
  return <PayrollDetail id={(await params).id} />;
}
