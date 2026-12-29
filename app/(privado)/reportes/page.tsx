import type { Metadata } from 'next';
import { Reports } from './reports';

export const metadata: Metadata = { title: 'Reportes · ContruControl' };

export default function ReportsPage() {
  return <Reports />;
}
