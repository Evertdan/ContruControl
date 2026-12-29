import type { Metadata } from 'next';
import { Logs } from './logs';

export const metadata: Metadata = { title: 'Bitácoras · ContruControl' };

export default function LogsPage() {
  return <Logs />;
}
