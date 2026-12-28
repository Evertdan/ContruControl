import type { Metadata } from 'next';
import { CompareLogs } from './compare-logs';

export const metadata: Metadata = { title: 'Comparar bitácoras · ContruControl' };

export default function CompareLogsPage() {
  return <CompareLogs />;
}
