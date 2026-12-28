import type { Metadata } from 'next';
import { Report } from './report';

export const metadata: Metadata = { title: 'Reportar falla · ContruControl' };

export default function ReportPage() {
  return <Report />;
}
