import type { Metadata } from 'next';
import { PendingList } from './pending-list';

export const metadata: Metadata = { title: 'Por subir · ContruControl' };

export default function PendingPage() {
  return <PendingList />;
}
